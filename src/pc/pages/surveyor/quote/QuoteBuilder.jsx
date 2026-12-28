import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import Spinner from '../../../components/Spinner'
import { Select } from '../../../components/form'
import {
  formatGBP,
  lineTotal,
  computeTotals,
  categoryLabel,
  UNITS,
} from '../../../lib/money'
import { generateQuotePdf } from '../../../lib/pdf/quotePdf'
import { generateReportPdf } from '../../../lib/pdf/reportPdf'
import { generateScopePdf } from '../../../lib/pdf/scopePdf'
import { DAMP_WORK_TYPES } from '../../../lib/guarantee'
import { loadReportPhotos } from '../../../lib/pdf/loadReportPhotos'

const BUCKET = 'survey-files'

function addDays(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export default function QuoteBuilder() {
  // :id is the job. :quoteId is optional — a specific quote id, or the literal
  // 'new' to force-create a fresh quote. Omitted (legacy /quote route) opens the
  // job's first quote, creating one if none exists.
  const { id, quoteId } = useParams()
  const navigate = useNavigate()
  const { user, role } = useAuth()
  const isStaff = ['admin', 'owner', 'manager'].includes(role)
  const backPath = isStaff ? `/office/surveys/job/${id}` : `/pc/surveyor/job/${id}`

  const [job, setJob] = useState(null)
  const [survey, setSurvey] = useState(null)
  const [surveyorName, setSurveyorName] = useState('')
  const [surveyorQualifications, setSurveyorQualifications] = useState('')
  const [quote, setQuote] = useState(null)
  const [lines, setLines] = useState([])
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openCat, setOpenCat] = useState(null)
  const [saveState, setSaveState] = useState('idle')
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)

  const dirty = useRef(new Set())
  const timer = useRef(null)
  // Refs mirror latest state so the debounced flush never reads stale data.
  const linesRef = useRef([])
  const quoteRef = useRef(null)
  useEffect(() => { linesRef.current = lines }, [lines])
  useEffect(() => { quoteRef.current = quote }, [quote])

  // ── Load job, quote (create if missing), lines, templates ────────
  useEffect(() => {
    let active = true
    ;(async () => {
      const { data: jobRow, error: jobErr } = await supabase
        .from('survey_jobs')
        .select('*')
        .eq('id', id)
        .single()
      if (jobErr) {
        if (active) { setError(jobErr.message); setLoading(false) }
        return
      }

      let quoteRow = null
      const forceNew = quoteId === 'new'
      if (quoteId && !forceNew) {
        // Editing a specific quote.
        const { data } = await supabase.from('quotes').select('*').eq('id', quoteId).maybeSingle()
        quoteRow = data && data.job_id === id ? data : null
      } else if (!forceNew) {
        // Legacy route: the job's first (earliest) quote.
        const { data } = await supabase
          .from('quotes').select('*').eq('job_id', id)
          .order('created_at', { ascending: true }).limit(1).maybeSingle()
        quoteRow = data
      }

      if (!quoteRow) {
        // Allocate a unique quote number. The DB helper can under-count under
        // RLS, so we start from its best guess and retry the next number on
        // any collision. A job may now hold several quotes, so we never fall
        // back to an existing one — each allocation is a brand-new quote.
        const year = new Date().getFullYear()
        // Numbers start at NUMBER_START (not 1) so quotes look established.
        const NUMBER_START = 300
        let start = 1
        try {
          const { data: num } = await supabase.rpc('generate_quote_number')
          const mm = String(num || '').match(/(\d+)\s*$/)
          if (mm) start = parseInt(mm[1], 10)
        } catch { /* ignore — fall back to 1 */ }
        if (start < NUMBER_START) start = NUMBER_START

        for (let n = start; n < start + 300 && !quoteRow; n++) {
          const quote_number = `QT-${year}-${String(n).padStart(4, '0')}`
          const { data: created, error: insErr } = await supabase
            .from('quotes')
            .insert({ job_id: id, quote_number, vat_rate: 20, valid_days: 30, valid_until: addDays(30) })
            .select()
            .single()
          if (!insErr) { quoteRow = created; break }
          // Number already taken by another quote — try the next one.
        }
        if (!quoteRow) {
          if (active) { setError('Could not allocate a quote number.'); setLoading(false) }
          return
        }
        // Swap 'new' in the URL for the real id so refresh/back behave.
        if (forceNew && active) navigate(`/pc/surveyor/job/${id}/quote/${quoteRow.id}`, { replace: true })
      }

      const { data: lineRows } = await supabase
        .from('quote_lines')
        .select('*')
        .eq('quote_id', quoteRow.id)
        .order('sort_order', { ascending: true })

      const { data: tmpl } = await supabase
        .from('pricing_templates')
        .select('*')
        .eq('active', true)
        .order('category', { ascending: true })

      // Survey findings + surveyor name (for the PDF), and any existing docs.
      const { data: surveyRow } = await supabase
        .from('survey_data')
        .select('*')
        .eq('job_id', id)
        .maybeSingle()
      let name = ''
      let quals = ''
      if (jobRow.assigned_surveyor_id) {
        const { data: prof } = await supabase
          .from('pc_profiles')
          .select('full_name')
          .eq('id', jobRow.assigned_surveyor_id)
          .single()
        name = prof?.full_name ?? ''
        quals = prof?.qualifications ?? ''
      }
      if (!active) return
      setJob(jobRow)
      setSurvey(surveyRow ?? {})
      setSurveyorName(name)
      setSurveyorQualifications(quals)
      setQuote(quoteRow)
      setLines(lineRows ?? [])
      setTemplates(tmpl ?? [])
      setLoading(false)
    })()
    return () => { active = false }
  }, [id, quoteId])

  // ── Persist totals to the quote row ──────────────────────────────
  const saveTotals = useCallback(
    async (currentLines, vatRate) => {
      const totals = computeTotals(currentLines, vatRate)
      const qid = quoteRef.current?.id
      if (qid) await supabase.from('quotes').update(totals).eq('id', qid)
      setQuote((q) => ({ ...q, ...totals }))
    },
    []
  )

  // ── Debounced flush of edited lines + totals ─────────────────────
  const flush = useCallback(async () => {
    const ids = [...dirty.current]
    dirty.current.clear()
    if (!ids.length) return
    setSaveState('saving')
    try {
      const current = linesRef.current
      for (const lid of ids) {
        const line = current.find((l) => l.id === lid)
        if (!line) continue
        const { error } = await supabase
          .from('quote_lines')
          .update({
            description: line.description,
            specification: line.specification,
            quantity: Number(line.quantity) || 0,
            unit_price: Number(line.unit_price) || 0,
            unit: line.unit,
            sort_order: line.sort_order,
            is_damp_proofing: !!line.is_damp_proofing,
            damp_work_type: line.damp_work_type || null,
          })
          .eq('id', lid)
        if (error) throw error
      }
      await saveTotals(current, quoteRef.current?.vat_rate)
      setSaveState('saved')
      setTimeout(() => setSaveState('idle'), 1500)
    } catch (e) {
      console.error('Quote save failed:', e.message)
      setSaveState('error')
    }
  }, [saveTotals])

  function schedule() {
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 600)
  }

  function editLine(lid, field, value) {
    setLines((prev) =>
      prev.map((l) => (l.id === lid ? { ...l, [field]: value } : l))
    )
    dirty.current.add(lid)
    schedule()
  }

  async function addLine(payload) {
    const sort_order = lines.length
      ? Math.max(...lines.map((l) => l.sort_order ?? 0)) + 1
      : 0
    const { data, error } = await supabase
      .from('quote_lines')
      .insert({ job_id: id, quote_id: quote.id, sort_order, ...payload })
      .select()
      .single()
    if (error) return setError(error.message)
    const next = [...lines, data]
    setLines(next)
    await saveTotals(next, quote.vat_rate)
  }

  function addFromTemplate(t) {
    addLine({
      description: t.description,
      specification: t.specification,
      quantity: 1,
      unit: t.unit,
      unit_price: t.unit_price,
    })
  }

  function addCustom() {
    addLine({
      description: '',
      specification: '',
      quantity: 1,
      unit: 'item',
      unit_price: 0,
    })
  }

  async function deleteLine(lid) {
    const next = lines.filter((l) => l.id !== lid)
    setLines(next)
    await supabase.from('quote_lines').delete().eq('id', lid)
    await saveTotals(next, quote.vat_rate)
  }

  async function move(lid, dir) {
    const idx = lines.findIndex((l) => l.id === lid)
    const swap = idx + dir
    if (swap < 0 || swap >= lines.length) return
    const next = [...lines]
    ;[next[idx], next[swap]] = [next[swap], next[idx]]
    next.forEach((l, i) => (l.sort_order = i))
    setLines(next)
    // persist both sort orders
    await Promise.all(
      next.map((l) =>
        supabase.from('quote_lines').update({ sort_order: l.sort_order }).eq('id', l.id)
      )
    )
  }

  async function updateValidUntil(date) {
    setQuote((q) => ({ ...q, valid_until: date }))
    await supabase.from('quotes').update({ valid_until: date }).eq('id', quote.id)
  }

  // Optional friendly name for this quote (e.g. "Flat 1") — helps tell quotes
  // apart on the office job page when a job has several. Saved on blur.
  function editLabel(value) {
    setQuote((q) => ({ ...q, label: value }))
  }
  async function saveLabel(value) {
    await supabase.from('quotes').update({ label: value?.trim() || null }).eq('id', quote.id)
  }

  // Build both PDFs in memory and store them. They are never opened or saved
  // on the surveyor's device — only uploaded for the office to review.
  async function buildAndUploadPdfs() {
    clearTimeout(timer.current)
    await flush() // persist any pending line edits first
    const totals = computeTotals(lines, quote.vat_rate)

    const qdoc = generateQuotePdf({ job, survey: survey ?? {}, quote: { ...quote, ...totals }, lines, surveyorName })
    const { error: qUp } = await supabase.storage
      .from(BUCKET)
      .upload(`${id}/documents/quote-${quote.quote_number}.pdf`, qdoc.output('blob'), { upsert: true, contentType: 'application/pdf' })
    if (qUp) throw qUp

    const photos = await loadReportPhotos(id)
    const rdoc = generateReportPdf({ job, survey: survey ?? {}, photos, surveyorName, surveyorQualifications })
    const { error: rUp } = await supabase.storage
      .from(BUCKET)
      .upload(`${id}/documents/report-${job.job_number}.pdf`, rdoc.output('blob'), { upsert: true, contentType: 'application/pdf' })
    if (rUp) throw rUp

    // Internal Scope of Works for the remedial team (no prices).
    const sdoc = generateScopePdf({ job, survey: survey ?? {}, lines, surveyorName })
    const { error: sUp } = await supabase.storage
      .from(BUCKET)
      .upload(`${id}/documents/scope-${job.job_number}.pdf`, sdoc.output('blob'), { upsert: true, contentType: 'application/pdf' })
    if (sUp) throw sUp
  }

  async function submitForApproval() {
    if (!lines.length) {
      setError('Add at least one line before submitting.')
      setConfirmSubmit(false)
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await buildAndUploadPdfs() // quote + report generated and stored for the office
      const now = new Date().toISOString()
      const { error: qErr } = await supabase
        .from('quotes')
        .update({ submitted_for_approval_at: now, submitted_by: user.id })
        .eq('id', quote.id)
      if (qErr) throw qErr
      const { error: jErr } = await supabase
        .from('survey_jobs')
        .update({ status: 'quote_pending_approval', updated_at: now })
        .eq('id', id)
      if (jErr) throw jErr
      await supabase.from('audit_log').insert({
        job_id: id,
        user_id: user.id,
        action: 'quote_submitted',
        detail: `Quote ${quote.quote_number} submitted for approval`,
      })
      navigate(backPath)
    } catch (e) {
      setError(e.message)
      setSubmitting(false)
      setConfirmSubmit(false)
    }
  }

  // Office: pull the surveyor's specified works into the quote as unpriced lines
  // ready to price up.
  async function importSpec() {
    const recs = (survey?.recommendations || []).filter((r) => (r.work_item || '').trim())
    if (!recs.length) {
      setError('The surveyor has not specified any works to import.')
      return
    }
    setError('')
    const base = lines.length ? Math.max(...lines.map((l) => l.sort_order ?? 0)) + 1 : 0
    const payloads = recs.map((r, i) => ({
      job_id: id,
      quote_id: quote.id,
      sort_order: base + i,
      description: r.work_item || '',
      specification: r.specification || '',
      quantity: Number(r.quantity) || 1,
      unit: r.unit || 'item',
      unit_price: 0,
      is_damp_proofing: !!r.is_damp_proofing,
    }))
    const { data, error } = await supabase.from('quote_lines').insert(payloads).select()
    if (error) {
      setError(error.message)
      return
    }
    const next = [...lines, ...(data || [])]
    setLines(next)
    await saveTotals(next, quote.vat_rate)
    await addIbg(next) // IBG is added as standard, at 10% of the imported works
  }

  // Office: AI draft. Sends the surveyor's specified works + findings + the
  // pricing library to Claude, which returns DRAFT priced lines. The office
  // MUST review every price before submitting — nothing is sent to the
  // customer here. Lines land as normal, fully-editable quote_lines.
  async function aiDraft() {
    const recs = (survey?.recommendations || []).filter((r) => (r.work_item || '').trim())
    if (!recs.length) {
      setError('The surveyor has not specified any works to draft from.')
      return
    }
    setAiBusy(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/ai-draft-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({ jobId: id }),
      })
      const out = await r.json()
      if (!r.ok) throw new Error(out.error || 'AI drafting failed.')
      const drafted = out.lines || []
      if (!drafted.length) { setError('AI returned no lines.'); return }
      const base = lines.length ? Math.max(...lines.map((l) => l.sort_order ?? 0)) + 1 : 0
      const payloads = drafted.map((d, i) => ({
        job_id: id,
        quote_id: quote.id,
        sort_order: base + i,
        description: d.description || '',
        specification: d.specification || '',
        quantity: Number(d.quantity) || 1,
        unit: d.unit || 'item',
        unit_price: Number(d.unit_price) || 0,
        is_damp_proofing: !!d.is_damp_proofing,
        damp_work_type: d.damp_work_type || null,
      }))
      const { data, error } = await supabase.from('quote_lines').insert(payloads).select()
      if (error) throw error
      const next = [...lines, ...(data || [])]
      setLines(next)
      await saveTotals(next, quote.vat_rate)
    } catch (e) {
      setError(e.message)
    } finally {
      setAiBusy(false)
    }
  }

  // Insurance-Backed Guarantee — added as standard at 10% of the works subtotal
  // (ex VAT; VAT applies on top like any line). Office can then adjust the exact
  // premium or remove it. Re-running it re-bases an existing IBG line to 10%.
  async function addIbg(base = lines) {
    const works = base
      .filter((l) => !l.is_ibg && !l.is_survey_credit)
      .reduce((s, l) => s + lineTotal(l), 0)
    const price = Math.round(works * 0.1 * 100) / 100
    const existing = base.find((l) => l.is_ibg)
    if (existing) {
      const next = base.map((l) => (l.is_ibg ? { ...l, unit_price: price } : l))
      setLines(next)
      await supabase.from('quote_lines').update({ unit_price: price }).eq('id', existing.id)
      await saveTotals(next, quote.vat_rate)
      return
    }
    const sort_order = base.length ? Math.max(...base.map((l) => l.sort_order ?? 0)) + 1 : 0
    const { data, error } = await supabase
      .from('quote_lines')
      .insert({
        job_id: id,
        quote_id: quote.id,
        sort_order,
        description: 'Insurance-Backed Guarantee',
        specification: 'Insurance-backed guarantee covering the damp-proofing works.',
        quantity: 1,
        unit: 'item',
        unit_price: price,
        is_ibg: true,
        is_damp_proofing: false,
      })
      .select()
      .single()
    if (error) {
      setError(error.message)
      return
    }
    const next = [...base, data]
    setLines(next)
    await saveTotals(next, quote.vat_rate)
  }

  // 50% survey-fee credit — a real deducted (negative) line. A Standard survey is
  // £299+VAT (credit £149.50 ex VAT), Advanced is £399+VAT (credit £199.50). We
  // default from the job's survey_type where known; the office can edit the amount
  // inline. Excluded from the IBG base above. One credit per quote.
  async function addSurveyCredit() {
    if (lines.some((l) => l.is_survey_credit)) return
    const advanced = job?.survey_type === 'advanced'
    const credit = advanced ? 199.5 : 149.5
    const sort_order = lines.length ? Math.max(...lines.map((l) => l.sort_order ?? 0)) + 1 : 0
    const { data, error } = await supabase
      .from('quote_lines')
      .insert({
        job_id: id,
        quote_id: quote.id,
        sort_order,
        description: '50% survey fee credit',
        specification: `50% of the ${advanced ? 'Advanced' : 'Standard'} survey fee credited against these works.`,
        quantity: 1,
        unit: 'item',
        unit_price: -credit,
        is_survey_credit: true,
        is_damp_proofing: false,
      })
      .select()
      .single()
    if (error) {
      setError(error.message)
      return
    }
    const next = [...lines, data]
    setLines(next)
    await saveTotals(next, quote.vat_rate)
  }

  // Office edit: line changes autosave already — this persists any pending
  // edits, regenerates the quote + report PDFs so the documents match, and
  // returns to the office job page. Does not change the job's status.
  async function saveOfficeEdits() {
    if (!lines.length) {
      setError('Add at least one line before saving.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await buildAndUploadPdfs()
      await supabase.from('audit_log').insert({
        job_id: id,
        user_id: user.id,
        action: 'quote_edited',
        detail: `Quote ${quote.quote_number} edited by office`,
      })
      navigate(backPath)
    } catch (e) {
      setError(e.message)
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-full items-center justify-center bg-neutral-950">
        <Spinner light />
      </div>
    )
  }
  if (error || !job || !quote) {
    return (
      <div className="mx-auto max-w-md px-5 pt-10">
        <p className="rounded-xl border border-status-declined/30 bg-status-declined/10 p-5 text-center text-sm text-status-declined">
          {error || 'Could not load quote.'}
        </p>
        <button
          onClick={() => navigate(backPath)}
          className="mt-4 w-full text-center text-sm font-semibold text-brand-yellow"
        >
          ← Back to job
        </button>
      </div>
    )
  }

  const totals = computeTotals(lines, quote.vat_rate)
  // Running subtotal of the damp-proofing lines (ex VAT) — the value guaranteed
  // on the certificate.
  const guaranteedValue = lines
    .filter((l) => l.is_damp_proofing && !l.is_ibg)
    .reduce((s, l) => s + lineTotal(l), 0)
  // Surveyor can edit before submission (or after a rejection reopens it). The
  // office (staff) can always edit — that's how they adjust a quote after it's
  // already been submitted, approved, or sent.
  const quoteLocked = !isStaff && !['survey_complete', 'quote_rejected'].includes(job.status)
  const byCat = templates.reduce((acc, t) => {
    ;(acc[t.category] ||= []).push(t)
    return acc
  }, {})

  return (
    <div className="flex min-h-full flex-col bg-neutral-950">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-white/10 bg-brand-black/95 px-4 pb-3 pt-4 backdrop-blur" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1rem)' }}>
        <div className="mx-auto flex max-w-md items-center justify-between">
          <button onClick={() => navigate(backPath)} className="text-sm font-semibold text-brand-yellow">
            ✕ Close
          </button>
          <SaveIndicator state={saveState} />
        </div>
        <div className="mx-auto mt-2 max-w-md">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-yellow">
            {quote.quote_number}
          </p>
          <h1 className="text-xl font-extrabold text-brand-white">Build Quote</h1>
          <p className="text-xs text-white/40">{job.customer_name}</p>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-5 py-6">
        <div className="mx-auto max-w-md space-y-6">
          {quoteLocked && (
            <div className="rounded-xl border border-status-pending/40 bg-status-pending/10 px-4 py-3 text-sm font-medium text-status-pending">
              This quote has been submitted and is now read-only.
            </div>
          )}
          <fieldset disabled={quoteLocked} className="m-0 min-w-0 space-y-6 border-0 p-0">
          {/* Optional quote name — useful when a job has several quotes */}
          <div>
            <label className="mb-1 block text-sm font-bold uppercase tracking-wider text-white/50">
              Quote name (optional)
            </label>
            <input
              value={quote.label ?? ''}
              onChange={(e) => editLabel(e.target.value)}
              onBlur={(e) => saveLabel(e.target.value)}
              placeholder='e.g. "Flat 1" or "Ground floor"'
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-base text-brand-white outline-none placeholder-white/30 focus:border-brand-yellow"
            />
          </div>
          {/* Populate the quote from the surveyor's specified works */}
          {(survey?.recommendations || []).some((r) => (r.work_item || '').trim()) && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={aiDraft}
                disabled={aiBusy}
                className="w-full rounded-xl border border-brand-yellow bg-brand-yellow py-3 text-sm font-extrabold text-brand-black active:opacity-80 disabled:opacity-50"
              >
                {aiBusy ? 'Drafting…' : `✨ Draft quote with AI (${(survey.recommendations || []).filter((r) => (r.work_item || '').trim()).length} works)`}
              </button>
              <button
                type="button"
                onClick={importSpec}
                className="w-full rounded-xl border border-brand-yellow bg-brand-yellow/10 py-3 text-sm font-bold text-brand-yellow active:bg-brand-yellow/20"
              >
                ↓ Import works unpriced (price them yourself)
              </button>
              <p className="text-xs text-white/40">
                AI drafts prices from your price list — always review every price before submitting.
              </p>
            </div>
          )}
          {/* Pricing library */}
          <section>
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/50">
              Add works from price list
            </h2>
            <div className="space-y-2">
              {Object.entries(byCat).map(([cat, items]) => (
                <div key={cat} className="overflow-hidden rounded-xl border border-white/10 bg-white/5">
                  <button
                    onClick={() => setOpenCat(openCat === cat ? null : cat)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-base font-semibold text-brand-white"
                  >
                    {categoryLabel(cat)}
                    <span className="text-white/40">{openCat === cat ? '▾' : '▸'}</span>
                  </button>
                  {openCat === cat && (
                    <div className="divide-y divide-white/5 border-t border-white/10">
                      {items.map((t) => (
                        <button
                          key={t.id}
                          onClick={() => addFromTemplate(t)}
                          className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left active:bg-white/5"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-brand-white">{t.description}</p>
                            <p className="truncate text-xs text-white/40">{t.specification}</p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-sm font-bold text-brand-yellow">{formatGBP(t.unit_price)}</p>
                            <p className="text-xs text-white/40">/ {t.unit}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <button
              onClick={addCustom}
              className="mt-2 w-full rounded-xl border-2 border-dashed border-white/20 py-3 text-sm font-bold text-white/70 active:bg-white/5"
            >
              + Add custom line
            </button>
            <button
              onClick={() => addIbg()}
              className="mt-2 w-full rounded-xl border-2 border-dashed border-brand-yellow/40 py-3 text-sm font-bold text-brand-yellow active:bg-brand-yellow/10"
            >
              + Insurance-Backed Guarantee (10% of works)
            </button>
            <button
              onClick={addSurveyCredit}
              disabled={lines.some((l) => l.is_survey_credit)}
              className="mt-2 w-full rounded-xl border-2 border-dashed border-white/20 py-3 text-sm font-bold text-white/70 active:bg-white/5 disabled:opacity-40"
            >
              − 50% survey fee credit
            </button>
          </section>

          {/* Quote lines */}
          <section>
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-white/50">
              Quote ({lines.length})
            </h2>
            {lines.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-white/5 p-4 text-center text-sm text-white/50">
                No lines yet. Add works from the price list above.
              </p>
            ) : (
              <div className="space-y-3">
                {lines.map((line, i) => (
                  <LineCard
                    key={line.id}
                    line={line}
                    first={i === 0}
                    last={i === lines.length - 1}
                    onEdit={(f, v) => editLine(line.id, f, v)}
                    onDelete={() => deleteLine(line.id)}
                    onMove={(dir) => move(line.id, dir)}
                  />
                ))}
              </div>
            )}
          </section>
          </fieldset>
        </div>
      </main>

      {/* Totals + actions */}
      <footer className="sticky bottom-0 border-t border-white/10 bg-brand-black px-5 py-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1rem)' }}>
        <div className="mx-auto max-w-md">
          <div className="mb-3 space-y-1 text-sm">
            <Row label="Subtotal (ex VAT)" value={formatGBP(totals.subtotal)} />
            <Row label={`VAT (${quote.vat_rate}%)`} value={formatGBP(totals.vat_amount)} />
            <div className="flex items-center justify-between rounded-lg bg-brand-yellow px-3 py-2 text-brand-black">
              <span className="text-base font-bold">TOTAL</span>
              <span className="text-lg font-extrabold">{formatGBP(totals.total_inc_vat)}</span>
            </div>
            <div className="flex items-center justify-between pt-1 text-white/60">
              <span>Guaranteed value (ex VAT)</span>
              <span className="font-semibold text-brand-white">{formatGBP(guaranteedValue)}</span>
            </div>
          </div>
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="text-white/60">Valid until</span>
            <input
              type="date"
              value={quote.valid_until ?? ''}
              disabled={quoteLocked}
              onChange={(e) => updateValidUntil(e.target.value)}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-brand-white outline-none focus:border-brand-yellow disabled:opacity-50"
            />
          </div>
          {error && (
            <p className="mb-2 rounded-lg bg-status-declined/15 px-3 py-2 text-xs font-medium text-status-declined">
              {error}
            </p>
          )}
          {['survey_complete', 'quote_rejected'].includes(job.status) ? (
            <>
              <button
                onClick={() => setConfirmSubmit(true)}
                disabled={submitting || lines.length === 0}
                className="w-full rounded-xl bg-brand-yellow py-3.5 text-base font-bold text-brand-black active:brightness-95 disabled:opacity-40"
              >
                Submit for approval
              </button>
              <p className="mt-2 text-center text-xs text-white/40">
                {lines.length === 0
                  ? 'Add or import at least one line to submit.'
                  : 'Generates the quote, report &amp; scope, then sends for approval.'}
              </p>
            </>
          ) : (
            <>
              <button
                onClick={saveOfficeEdits}
                disabled={submitting || lines.length === 0}
                className="w-full rounded-xl bg-brand-yellow py-3.5 text-base font-bold text-brand-black active:brightness-95 disabled:opacity-40"
              >
                {submitting ? 'Saving…' : 'Save & update documents'}
              </button>
              <p className="mt-2 text-center text-xs text-white/40">
                Saves your changes and regenerates the quote, report &amp; scope to match.
              </p>
            </>
          )}
        </div>
      </footer>

      {confirmSubmit && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-xl border border-white/15 bg-neutral-900 p-6">
            <h2 className="text-lg font-bold text-brand-white">
              Submit quote for approval?
            </h2>
            <p className="mt-2 text-sm text-white/60">
              {quote.quote_number} — {formatGBP(totals.total_inc_vat)} inc VAT.
              This sends the quote &amp; survey report to the office to review.
              You won’t be able to edit it while it’s under review.
            </p>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmSubmit(false)}
                className="flex-1 rounded-xl border border-white/20 py-3 text-base font-semibold text-brand-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={submitForApproval}
                className="flex-1 rounded-xl bg-brand-yellow py-3 text-base font-bold text-brand-black disabled:opacity-60"
              >
                {submitting ? 'Submitting…' : 'Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

function LineCard({ line, first, last, onEdit, onDelete, onMove }) {
  const numCls =
    'w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-base text-brand-white outline-none focus:border-brand-yellow'
  return (
    <div className="rounded-xl border border-white/15 bg-white/5 p-3">
      <input
        value={line.description ?? ''}
        onChange={(e) => onEdit('description', e.target.value)}
        placeholder="Description"
        className="mb-2 w-full bg-transparent text-base font-semibold text-brand-white outline-none placeholder-white/30"
      />
      <input
        value={line.specification ?? ''}
        onChange={(e) => onEdit('specification', e.target.value)}
        placeholder="Specification (optional)"
        className="mb-3 w-full bg-transparent text-sm text-white/60 outline-none placeholder-white/30"
      />
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="mb-1 block text-xs text-white/40">Qty</label>
          <input type="number" inputMode="decimal" value={line.quantity ?? ''} onChange={(e) => onEdit('quantity', e.target.value)} className={numCls} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-white/40">Unit</label>
          <Select options={UNITS} value={line.unit} placeholder="unit" onChange={(e) => onEdit('unit', e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-white/40">Unit £</label>
          <input type="number" inputMode="decimal" value={line.unit_price ?? ''} onChange={(e) => onEdit('unit_price', e.target.value)} className={numCls} />
        </div>
      </div>
      {!line.is_ibg && !line.is_survey_credit && (
        <label className="mt-3 flex items-center gap-2 text-sm text-white/70">
          <input
            type="checkbox"
            checked={!!line.is_damp_proofing}
            onChange={(e) => onEdit('is_damp_proofing', e.target.checked)}
            className="h-4 w-4 accent-brand-yellow"
          />
          Damp proofing work (guaranteed)
        </label>
      )}
      {line.is_damp_proofing && !line.is_ibg && !line.is_survey_credit && (
        <div className="mt-2">
          <label className="mb-1 block text-xs text-white/40">Guarantee type (sets the period)</label>
          <Select
            options={DAMP_WORK_TYPES}
            value={line.damp_work_type}
            placeholder="Select type"
            onChange={(e) => onEdit('damp_work_type', e.target.value)}
          />
        </div>
      )}
      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <IconBtn disabled={first} onClick={() => onMove(-1)}>↑</IconBtn>
          <IconBtn disabled={last} onClick={() => onMove(1)}>↓</IconBtn>
          <button onClick={onDelete} className="ml-1 text-sm font-semibold text-status-declined">Delete</button>
        </div>
        <p className="text-base font-bold text-brand-white">{formatGBP(lineTotal(line))}</p>
      </div>
    </div>
  )
}

function IconBtn({ disabled, onClick, children }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 text-brand-white disabled:opacity-30"
    >
      {children}
    </button>
  )
}

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between text-white/70">
      <span>{label}</span>
      <span className="font-semibold text-brand-white">{value}</span>
    </div>
  )
}

function SaveIndicator({ state }) {
  const map = {
    saving: { text: 'Saving…', cls: 'text-white/50' },
    saved: { text: 'Saved ✓', cls: 'text-status-approved' },
    error: { text: 'Save failed', cls: 'text-status-declined' },
    idle: { text: 'All changes saved', cls: 'text-white/30' },
  }
  const { text, cls } = map[state] || map.idle
  return <span className={`text-xs font-medium ${cls}`}>{text}</span>
}
