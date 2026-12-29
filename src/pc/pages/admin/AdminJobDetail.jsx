import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useNavigate, useOutletContext, Link } from 'react-router-dom'
import JSZip from 'jszip'
import { supabase } from '../../lib/supabase'
import { buildEmail } from '../../lib/emailTemplates'
import TaskModal from '../../../components/TaskModal'
import { useAuth as usePcAuth } from '../../context/AuthContext'
import { generateReportPdf } from '../../lib/pdf/reportPdf'
import { generateScopePdf } from '../../lib/pdf/scopePdf'
import { loadReportPhotos } from '../../lib/pdf/loadReportPhotos'
import GuaranteePanel from './GuaranteePanel'
import { customerKey } from '../../../lib/customers'
import PipelinePanel from './PipelinePanel'
import EmailComposer from './EmailComposer'
import { pipelineStage, PIPELINE, PIPELINE_COLOR } from '../../lib/pipeline'
import { setJobStage } from '../../lib/setStage'
import { useAuth } from '../../context/AuthContext'
import Spinner from '../../components/Spinner'
import { formatGBP, lineTotal } from '../../lib/money'
import {
  DAMP_TYPES,
  SEVERITIES,
  URGENCIES,
  READING_TYPES,
  MATERIALS,
  ROOM_CONDITIONS,
  EXTERNAL_ITEMS,
  EXTERNAL_CONDITIONS,
} from '../../lib/surveyOptions'

const BUCKET = 'survey-files'
const lbl = (opts, v) => opts.find((o) => o.value === v)?.label || v || '—'
const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

const ACTION_LABEL = {
  survey_complete: 'Survey completed',
  quote_submitted: 'Quote submitted for approval',
  quote_approved: 'Quote approved',
  quote_rejected: 'Quote rejected',
  quote_sent: 'Quote sent to customer',
}

export default function AdminJobDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { profilesById, reload: reloadAggregate } = useOutletContext()

  const [d, setD] = useState(null) // {job, survey, quote, lines, photos, audit, docs}
  const [composing, setComposing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [confirmSend, setConfirmSend] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [lightbox, setLightbox] = useState(null) // photo being viewed full-size
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [customerLink, setCustomerLink] = useState('')
  const [linkBusy, setLinkBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    const [jobR, surveyR, quotesR, photoR, auditR, docsR] = await Promise.all([
      supabase.from('survey_jobs').select('*').eq('id', id).single(),
      supabase.from('survey_data').select('*').eq('job_id', id).maybeSingle(),
      supabase.from('quotes').select('*').eq('job_id', id).order('created_at', { ascending: true }),
      supabase.from('survey_photos').select('*').eq('job_id', id).order('uploaded_at'),
      supabase.from('audit_log').select('*').eq('job_id', id).order('created_at', { ascending: false }),
      supabase.storage.from(BUCKET).list(`${id}/documents`),
    ])
    const quotes = quotesR.data ?? []
    // The "active" quote is the one currently in the approve→send workflow (the
    // job's status mirrors it). Rank by how far along it is, newest wins ties.
    const rank = (q) =>
      q.sent_to_customer_at ? 4 : q.approved_at ? 3 : q.submitted_for_approval_at ? 2 : 1
    const active = [...quotes].sort(
      (a, b) => rank(b) - rank(a) || new Date(b.created_at) - new Date(a.created_at)
    )[0] || null
    // Lines for the active quote drive the on-page quote panel + totals.
    const { data: linesR } = active
      ? await supabase.from('quote_lines').select('*').eq('quote_id', active.id).order('sort_order')
      : { data: [] }
    // Serve small thumbnails for the grid and a right-sized image for the
    // lightbox via Supabase image transforms — a fraction of the bandwidth of
    // the full-size originals (which can be 3-5MB each). Full originals are only
    // pulled for an explicit download.
    const photos = await Promise.all(
      (photoR.data ?? []).map(async (p) => {
        const [{ data: thumb }, { data: view }] = await Promise.all([
          supabase.storage.from(BUCKET).createSignedUrl(p.photo_url, 3600, { transform: { width: 400, quality: 55 } }),
          supabase.storage.from(BUCKET).createSignedUrl(p.photo_url, 3600, { transform: { width: 1600, quality: 75 } }),
        ])
        return { ...p, thumbUrl: thumb?.signedUrl, viewUrl: view?.signedUrl }
      })
    )
    setD({
      job: jobR.data,
      survey: surveyR.data ?? {},
      quote: active,
      quotes,
      lines: linesR ?? [],
      photos,
      audit: auditR.data ?? [],
      docs: docsR.data ?? [],
    })
    setLoading(false)
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  // The surveyor no longer builds the quote, so the survey report + scope are no
  // longer generated at quote-submit time. Auto-build them (once) the first time
  // the office opens a completed survey that has no report yet — runs the same
  // client-side pipeline as the manual "Rebuild" button, on the office's device.
  const autoGenRef = useRef(false)
  useEffect(() => {
    if (!d || busy || autoGenRef.current) return
    const surveyDone = !!d.survey?.completed_at
    const hasReport = d.docs.some((f) => f.name.startsWith('report-'))
    if (surveyDone && !hasReport) {
      autoGenRef.current = true
      rebuildReport()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, busy])

  // Clean, email-ready download name: "Anne Waldock - Survey Report - 2026-09-22.pdf".
  // Customer-first so files are recognisable in the office Downloads folder, and
  // the date makes the most recent one obvious.
  function docFilename(niceName) {
    const cust = (job?.customer_name || 'Customer').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim()
    const label = niceName.replace(/\s*PDF$/i, '').trim()
    const date = new Date().toISOString().slice(0, 10)
    return `${cust} - ${label} - ${date}.pdf`
  }

  async function downloadDoc(prefix, niceName) {
    const file = d.docs.find((f) => f.name.startsWith(prefix))
    if (!file) return setError(`${niceName} not generated yet.`)
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(`${id}/documents/${file.name}`, 120, { download: docFilename(niceName) })
    if (error) return setError(error.message)
    window.open(data.signedUrl, '_blank')
  }

  // Download a single photo at full resolution.
  async function downloadPhoto(p) {
    const name = p.photo_url.split('/').pop()
    const { data, error } = await supabase.storage
      .from(BUCKET).createSignedUrl(p.photo_url, 120, { download: name })
    if (error) return setError(error.message)
    window.open(data.signedUrl, '_blank')
  }

  // Download every photo on the job as a single zip.
  async function downloadAllPhotos() {
    if (!photos.length) return
    setBusy(true)
    setError('')
    try {
      const zip = new JSZip()
      let n = 1
      for (const p of photos) {
        try {
          const { data: full } = await supabase.storage.from(BUCKET).createSignedUrl(p.photo_url, 300)
          const buf = await (await fetch(full.signedUrl)).arrayBuffer()
          const ext = p.photo_url.split('.').pop() || 'jpg'
          const room = (p.room_name || 'photo').replace(/[^a-z0-9]+/gi, '-')
          zip.file(`${String(n).padStart(2, '0')}-${room}.${ext}`, buf)
          n++
        } catch { /* skip an unreadable one */ }
      }
      const blob = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(job?.customer_name || job.job_number).replace(/[\\/:*?"<>|]+/g, '').trim()} - Photos.zip`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  // Open the PDF inline in a new browser tab (no download flag → browser renders it).
  async function viewDoc(prefix, niceName) {
    const file = d.docs.find((f) => f.name.startsWith(prefix))
    if (!file) return setError(`${niceName} not generated yet.`)
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(`${id}/documents/${file.name}`, 300)
    if (error) return setError(error.message)
    window.open(data.signedUrl, '_blank')
  }

  // Rebuild the survey report + scope of works from the CURRENT survey data.
  // Use this after a survey has been edited/re-completed so the documents match.
  async function rebuildReport() {
    setBusy(true)
    setError('')
    try {
      const { job, survey, lines } = d
      const surveyorName = profilesById[job.assigned_surveyor_id]?.full_name || ''
      const surveyorQualifications = profilesById[job.assigned_surveyor_id]?.qualifications || ''
      const photos = await loadReportPhotos(id)
      const rdoc = generateReportPdf({ job, survey, photos, surveyorName, surveyorQualifications })
      const { error: rErr } = await supabase.storage
        .from(BUCKET)
        .upload(`${id}/documents/report-${job.job_number}.pdf`, rdoc.output('blob'), {
          upsert: true, contentType: 'application/pdf',
        })
      if (rErr) throw rErr
      const sdoc = generateScopePdf({ job, survey, lines, surveyorName })
      await supabase.storage
        .from(BUCKET)
        .upload(`${id}/documents/scope-${job.job_number}.pdf`, sdoc.output('blob'), {
          upsert: true, contentType: 'application/pdf',
        })
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  // Long-lived, login-free link to the quote PDF — the asset GHL/Meta will
  // send (WhatsApp document, SMS link, or email). Valid ~1 year.
  async function getCustomerLink() {
    const file = d.docs.find((f) => f.name.startsWith('quote-'))
    if (!file) return setError('Generate the Quote PDF first.')
    setLinkBusy(true)
    setError('')
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(`${id}/documents/${file.name}`, 31536000)
    setLinkBusy(false)
    if (error) return setError(error.message)
    setCustomerLink(data.signedUrl)
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(customerLink)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked — user can select manually */
    }
  }

  async function runAction(jobStatus, quotePatch, action, detail) {
    setBusy(true)
    setError('')
    try {
      const now = new Date().toISOString()
      if (quotePatch) {
        if (!d.quote?.id) throw new Error('No quote to update.')
        const { error } = await supabase.from('quotes').update(quotePatch).eq('id', d.quote.id)
        if (error) throw error
      }
      const stageNudge = jobStatus === 'quote_sent' && ['booked', 'surveyed', 'survey_paid', 'report_sent', 'quote_requested', null, undefined].includes(d.job?.pipeline_stage) ? { pipeline_stage: 'quote_sent' } : {}
      const { error: jErr } = await supabase
        .from('survey_jobs')
        .update({ status: jobStatus, updated_at: now, ...stageNudge })
        .eq('id', id)
      if (jErr) throw jErr
      await supabase.from('audit_log').insert({ job_id: id, user_id: user.id, action, detail })
      await load()
      reloadAggregate?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
      setRejecting(false)
      setConfirmSend(false)
    }
  }

  const approve = () =>
    runAction(
      'quote_approved',
      { reviewed_by: user.id, approved_at: new Date().toISOString(), rejected_at: null, rejection_reason: null },
      'quote_approved',
      `Quote ${d.quote?.quote_number} approved`
    )

  const reject = () => {
    if (!reason.trim()) return setError('Please enter a rejection reason.')
    runAction(
      'quote_rejected',
      { reviewed_by: user.id, rejected_at: new Date().toISOString(), rejection_reason: reason.trim() },
      'quote_rejected',
      `Quote ${d.quote?.quote_number} rejected: ${reason.trim()}`
    )
  }

  // Really email the quote. New-style quotes go through the quote action (PDF must exist);
  // office-built quotes go through the branded email with the quote PDF attached.
  async function sendToCustomer() {
    const q = d.quote
    if (!q) return setError('No quote to send.')
    if (!d.job.customer_email) return setError('The customer has no email address on this job.')
    setBusy(true); setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }
      if (q.engine === 'v2') {
        const r = await fetch('/api/pc/send-quote', { method: 'POST', headers: H, body: JSON.stringify({ quoteId: q.id, action: 'send' }) })
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Could not send.')
      } else {
        const t = buildEmail('quote', { job: d.job, quote: q })
        const r = await fetch('/api/pc/send-email', { method: 'POST', headers: H, body: JSON.stringify({ to: d.job.customer_email, subject: t.subject, body: t.body, jobId: id, attach: ['quote'] }) })
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Could not send.')
        if (!j.attached) throw new Error('The quote PDF was not found on this job, so nothing was sent. Open the quote and save it first.')
        await supabase.from('quotes').update({ sent_to_customer_at: new Date().toISOString(), sent_by: user.id }).eq('id', q.id)
        await supabase.from('survey_jobs').update({ status: 'quote_sent', pipeline_stage: 'quote_sent', updated_at: new Date().toISOString() }).eq('id', id)
        await supabase.from('audit_log').insert({ job_id: id, user_id: user.id, action: 'quote_sent', detail: `Quote ${q.quote_number} emailed to ${d.job.customer_email}` })
      }
      setConfirmSend(false)
      await load(); reloadAggregate?.()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  // Mark which quote the customer accepted (or declined). On a multi-quote job
  // this is how you record the option they went with — it drives the shown
  // value, the pipeline and the surveyor's commission. Click again to clear.
  async function setQuoteResponse(quoteId, response) {
    setBusy(true)
    setError('')
    try {
      const now = new Date().toISOString()
      const { error } = await supabase
        .from('quotes')
        .update({ customer_response: response, customer_responded_at: response ? now : null })
        .eq('id', quoteId)
      if (error) throw error
      // Same database now: the server action puts an accepted quote on the works board (and moves the GHL card).
      try {
        const { data: { session } } = await supabase.auth.getSession()
        const r = await fetch('/api/pc/send-quote', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ quoteId, action: 'respond', response }) })
        if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Could not record the response') }
      } catch (e) { throw e }
      // Accepting nudges the pipeline to "Accepted" if it's still pre-accept
      // (via the server so the GHL sales board moves too).
      if (response === 'accepted' && !['works_booked', 'works_in_progress', 'works_complete', 'paid', 'lost'].includes(job.pipeline_stage)) {
        await setJobStage(job, 'accepted')
      }
      await load()
      reloadAggregate?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  // Survey complete → email the customer "report ready, pay to receive it" with
  // the Stripe link. On payment, the webhook auto-releases the report.
  const [feeSheet, setFeeSheet] = useState(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const { pcDivisionId } = usePcAuth()
  async function requestReportPayment(feeExVat, feeNote) {
    setFeeSheet(false)
    setBusy(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/request-report-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({ jobId: id, fee_ex_vat: feeExVat, fee_note: feeNote }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not send.')
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function markSurveyFeePaid() {
    if (!window.confirm('Mark the survey fee as PAID?\n\nUse this for a payment taken outside the app (e.g. bank transfer). Remember to send the report if it has not gone out yet.')) return
    setBusy(true)
    setError('')
    try {
      const now = new Date().toISOString()
      const laterStages = ['survey_paid', 'report_sent', 'quote_requested', 'quote_sent', 'accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid']
      const patch = { survey_fee_paid_at: now, updated_at: now }
      if (!laterStages.includes(job.pipeline_stage)) patch.pipeline_stage = 'survey_paid'
      const { error } = await supabase.from('survey_jobs').update(patch).eq('id', id)
      if (error) throw error
      await supabase.from('audit_log').insert({ job_id: id, user_id: null, action: 'survey_fee_marked_paid', detail: 'Survey fee marked paid manually (office)' })
      await load()
      reloadAggregate?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function raiseWorksInvoice(kind) {
    const label = kind === 'deposit' ? 'deposit (20%)' : 'balance'
    if (!window.confirm(`Raise the ${label} works invoice in Xero and create a Stripe payment link to send?`)) return
    setBusy(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/xero-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({ jobId: id, kind }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not raise the invoice.')
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function saveSchedule(patch) {
    setBusy(true)
    setError('')
    try {
      const { error } = await supabase
        .from('survey_jobs')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
      await load()
      reloadAggregate?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function assignSurveyor(surveyorId) {
    setBusy(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/assign', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ jobId: id, surveyorId: surveyorId || null }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not assign')
      await load()
      reloadAggregate?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  // Unlock the survey (so it's editable regardless of status) and open the
  // survey form for the office to edit. Also frees it up for the surveyor.
  async function editSurvey() {
    setBusy(true)
    setError('')
    try {
      const { error } = await supabase
        .from('survey_jobs')
        .update({ survey_unlocked: true })
        .eq('id', id)
      if (error) throw error
      await supabase.from('audit_log').insert({
        job_id: id, user_id: user.id, action: 'survey_unlocked',
        detail: 'Survey unlocked for editing by office',
      })
      navigate(`/pc/surveyor/job/${id}/survey`)
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  // Permanently delete the job + all its data/files (server-side, staff only).
  async function deleteJob() {
    setBusy(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/delete-job', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token || ''}`,
        },
        body: JSON.stringify({ jobId: id }),
      })
      const out = await r.json()
      if (!r.ok) throw new Error(out.error || 'Delete failed')
      reloadAggregate?.()
      navigate('/office/surveys/jobs')
    } catch (e) {
      setError(e.message)
      setBusy(false)
      setConfirmDelete(false)
    }
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center py-20">
        <Spinner light />
      </div>
    )
  }
  const { job, survey, quote, quotes = [], lines, photos, audit, docs } = d
  // Works invoicing (Xero): deposit (20% of the accepted quote's ex-VAT value)
  // + balance. Amounts shown inc VAT as a guide; the endpoint is authoritative.
  const worksBase = Number(quote?.subtotal) || 0
  const depPct = job?.deposit_pct != null ? Number(job.deposit_pct) : 0.20
  const depExVat = Math.round(worksBase * depPct * 100) / 100
  const depInc = Math.round(depExVat * 1.2 * 100) / 100
  const balInc = Math.round((worksBase - depExVat) * 1.2 * 100) / 100
  const quoteAccepted = quote?.customer_response === 'accepted'
  const showInvoicing = quoteAccepted || job?.xero_deposit_invoice_id || job?.xero_balance_invoice_id
  if (!job) {
    return (
      <div className="p-8">
        <BackLink onClick={() => navigate('/office/surveys/jobs')} />
        <p className="mt-6 text-white/60">Job not found.</p>
      </div>
    )
  }

  const surveyorName = profilesById[job.assigned_surveyor_id]?.full_name || '—'
  const surveyors = Object.values(profilesById).filter((p) => p.role === 'surveyor')
  const reviewerName = quote?.reviewed_by ? profilesById[quote.reviewed_by]?.full_name : null
  const hasQuotePdf = docs.some((f) => f.name.startsWith('quote-'))
  const hasReportPdf = docs.some((f) => f.name.startsWith('report-'))
  const hasScopePdf = docs.some((f) => f.name.startsWith('scope-'))
  const availableDocs = [hasQuotePdf && 'quote', hasReportPdf && 'report', hasScopePdf && 'scope'].filter(Boolean)
  // Report/scope are snapshots — flag when the survey changed after they were built.
  const reportDoc = docs.find((f) => f.name.startsWith('report-'))
  const reportStale =
    reportDoc && job.updated_at && new Date(job.updated_at) > new Date(reportDoc.updated_at)

  return (
    <div className="p-6 lg:p-8">
      <BackLink onClick={() => navigate(job.survey_type === 'free' ? '/office/surveys/free?tab=jobs' : '/office/surveys/paid?tab=jobs')} />

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-yellow">{job.job_number}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${job.survey_type === 'free' ? 'bg-brand-yellow text-brand-black' : 'bg-sky-500/30 text-sky-200'}`}>{job.survey_type === 'free' ? 'FREE SURVEY' : job.survey_type === 'advanced' ? 'PAID SURVEY · ADVANCED' : 'PAID SURVEY'}</span>
          </p>
          <h1 className="text-2xl font-extrabold text-brand-white"><Link to={`/office/customers/${encodeURIComponent(customerKey(job))}`} className="hover:underline" title="Open the customer">{job.customer_name}</Link></h1>
          <p className="text-white/60">{job.property_address}, {job.property_postcode}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-white/50">Surveyor:</span>
            <select
              value={job.assigned_surveyor_id || ''}
              disabled={busy}
              onChange={(e) => assignSurveyor(e.target.value)}
              className="rounded-lg border border-white/15 bg-neutral-900 px-2 py-1 text-brand-white outline-none focus:border-brand-yellow disabled:opacity-50"
            >
              <option value="">— Unassigned —</option>
              {surveyors.map((s) => (
                <option key={s.id} value={s.id}>{s.full_name}</option>
              ))}
            </select>
            {quote?.total_inc_vat ? (
              <span className="text-white/50">· Quote {formatGBP(quote.total_inc_vat)}</span>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-white/50">Survey:</span>
            <input
              type="date"
              value={job.survey_date || ''}
              disabled={busy}
              onChange={(e) => saveSchedule({ survey_date: e.target.value || null })}
              className="rounded-lg border border-white/15 bg-neutral-900 px-2 py-1 text-brand-white outline-none focus:border-brand-yellow disabled:opacity-50"
            />
            <input
              type="time"
              value={(job.survey_time || '').slice(0, 5)}
              disabled={busy}
              onChange={(e) => saveSchedule({ survey_time: e.target.value || null })}
              className="rounded-lg border border-white/15 bg-neutral-900 px-2 py-1 text-brand-white outline-none focus:border-brand-yellow disabled:opacity-50"
            />
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span
            className="rounded-full px-3 py-1 text-xs font-bold text-brand-black"
            style={{ backgroundColor: PIPELINE_COLOR[pipelineStage(job)] }}
          >
            {PIPELINE.find((s) => s.key === pipelineStage(job))?.label}
          </span>
          <div className="flex gap-2">
            {job.survey_type === 'free' ? (
              <>
                <button onClick={() => navigate(`/pc/surveyor/job/${id}/sheet`)} disabled={busy} className="rounded-lg border border-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-yellow disabled:opacity-40">Survey sheet</button>
                <button onClick={() => navigate(`/pc/surveyor/job/${id}/quote-v2/${quote?.engine === 'v2' ? quote.id : 'new'}`)} className="rounded-lg border border-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-yellow">{quote ? 'Quote' : 'Build quote'}</button>
              </>
            ) : (
              <>
                <button onClick={editSurvey} disabled={busy} className="rounded-lg border border-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-yellow disabled:opacity-40">Survey & report</button>
                <button onClick={() => navigate(quote?.engine === 'v2' ? `/pc/surveyor/job/${id}/quote-v2/${quote.id}` : `/pc/surveyor/job/${id}/quote/${quote?.id || 'new'}`)} className="rounded-lg border border-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-yellow">{quote ? 'Quote' : 'Build quote'}</button>
              </>
            )}
            <button
              onClick={() => setTaskOpen(true)}
              className="rounded-lg border border-white/20 px-3 py-1.5 text-sm font-bold text-brand-white"
            >
              Add to To do
            </button>
            <button
              onClick={() => setComposing(true)}
              className="rounded-lg bg-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-black"
            >
              ✉️ Email
            </button>
            {job.survey_type !== 'free' && <button
              onClick={() => setFeeSheet(true)}
              disabled={busy}
              className="rounded-lg border border-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-yellow disabled:opacity-40"
              title="Email the customer the report-ready payment request"
            >
              💷 Request survey fee
            </button>}
          </div>
          {job.survey_unlocked && (
            <span className="text-xs text-white/40">Unlocked for editing</span>
          )}
        </div>
      </div>

      {feeSheet && <SurveyFeeSheet job={job} onSend={requestReportPayment} onClose={() => setFeeSheet(false)} />}
      {taskOpen && pcDivisionId && <TaskModal divisionId={pcDivisionId} preset={{ customer_name: job.customer_name, job_kind: 'survey', job_id: job.id }} onClose={() => setTaskOpen(false)} />}
      {/* Survey fee status — clear at a glance (paid surveys only) */}
      {job.survey_type !== 'free' && <div className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${job.survey_fee_paid_at ? 'border-status-approved/40 bg-status-approved/10' : job.report_payment_requested_at ? 'border-brand-yellow/40 bg-brand-yellow/10' : 'border-white/10 bg-white/5'}`}>
        <div className="flex items-center gap-2 text-sm font-semibold">
          {job.survey_fee_paid_at ? (
            <span className="text-status-approved">✅ Survey fee PAID — {new Date(job.survey_fee_paid_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
          ) : job.report_payment_requested_at ? (
            <span className="text-brand-yellow">⏳ Survey fee {feeLabel(job)} AWAITING PAYMENT — requested {new Date(job.report_payment_requested_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
          ) : (
            <span className="text-white/60">Survey fee — not requested yet ({feeLabel(job)})</span>
          )}
        </div>
        {!job.survey_fee_paid_at && (
          <button onClick={markSurveyFeePaid} disabled={busy} className="rounded-lg border border-status-approved/50 px-3 py-1.5 text-xs font-bold text-status-approved disabled:opacity-40">
            Mark as paid
          </button>
        )}
      </div>}

      {error && (
        <p className="mt-4 rounded-lg bg-status-declined/15 px-3 py-2 text-sm font-medium text-status-declined">{error}</p>
      )}

      {composing && (
        <EmailComposer
          job={job}
          quote={quote}
          available={availableDocs}
          onClose={() => setComposing(false)}
          onSent={load}
        />
      )}

      {/* Customer pipeline / CRM stage */}
      <div className="mt-6">
        <PipelinePanel job={job} onUpdate={() => { load(); reloadAggregate?.() }} />
      </div>

      {/* Remedial works live in the Remedial works section once a quote is won; this legacy panel only shows for jobs that already carry works dates */}
      {(job.group_job_id || job.works_start_date) && <WorksAdminPanel job={job} onUpdate={() => { load(); reloadAggregate?.() }} />}

      {/* Works invoicing (Xero): 20% deposit on acceptance, balance on completion */}
      {showInvoicing && (
        <div className="mt-6 rounded-xl border border-white/10 bg-neutral-900 p-5">
          <h3 className="text-sm font-bold uppercase tracking-wide text-white/50">Works invoicing (Xero)</h3>
          <div className="mt-3 space-y-3">
            {[
              { kind: 'deposit', label: 'Deposit (20%)', amt: depInc, invNo: job.xero_deposit_invoice_number, invId: job.xero_deposit_invoice_id, link: job.deposit_stripe_link, paid: job.deposit_paid_at },
              { kind: 'balance', label: 'Balance', amt: balInc, invNo: job.xero_balance_invoice_number, invId: job.xero_balance_invoice_id, link: job.balance_stripe_link, paid: job.balance_paid_at },
            ].map((row) => (
              <div key={row.kind} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-brand-white">{row.label}</span>
                  {row.invId ? (
                    <span className="ml-2 text-xs text-white/50">
                      {row.invNo} · {row.paid ? <span className="font-bold text-status-approved">Paid ✓</span> : 'awaiting payment'}
                    </span>
                  ) : (
                    <span className="ml-2 text-xs text-white/40">≈ {formatGBP(row.amt)} inc VAT</span>
                  )}
                </div>
                {row.invId ? (
                  row.link && !row.paid && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => { navigator.clipboard?.writeText(row.link); setCopied(row.kind); setTimeout(() => setCopied(false), 1500) }}
                        className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold text-brand-white hover:bg-white/5"
                      >
                        {copied === row.kind ? 'Copied ✓' : 'Copy pay link'}
                      </button>
                    </div>
                  )
                ) : (
                  <button
                    onClick={() => raiseWorksInvoice(row.kind)}
                    disabled={busy || !quoteAccepted || !worksBase}
                    className="rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-brand-black disabled:opacity-50"
                    title={!quoteAccepted ? 'Mark a quote as accepted first' : ''}
                  >
                    Raise {row.kind} invoice
                  </button>
                )}
              </div>
            ))}
          </div>
          {!quoteAccepted && !job.xero_deposit_invoice_id && (
            <p className="mt-2 text-xs text-white/40">Mark a quote as accepted to enable works invoicing.</p>
          )}
        </div>
      )}

      {/* Approval / workflow panel — operates on the active quote */}
      <ApprovalPanel
        job={job}
        quote={quote}
        reviewerName={reviewerName}
        submitterName={quote?.submitted_by ? profilesById[quote.submitted_by]?.full_name : null}
        busy={busy}
        onApprove={approve}
        onStartReject={() => { setReason(''); setRejecting(true) }}
        onSend={() => setConfirmSend(true)}
      />

      {/* Quotes — a job can hold several (e.g. one per flat) */}
      <div className="mt-6">
        <Card title={`Quotes (${quotes.length})`}>
          <div className="space-y-2">
            {quotes.length === 0 && (
              <p className="text-sm text-white/50">No quotes yet.</p>
            )}
            {quotes.map((q) => {
              const isActive = q.id === quote?.id
              const st = q.sent_to_customer_at
                ? 'Sent'
                : q.approved_at
                  ? 'Approved'
                  : q.rejected_at
                    ? 'Rejected'
                    : q.submitted_for_approval_at
                      ? 'Pending approval'
                      : 'Draft'
              const hasPdf = docs.some((f) => f.name.startsWith(`quote-${q.quote_number}`))
              return (
                <div
                  key={q.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                    q.customer_response === 'accepted'
                      ? 'border-status-approved/50 bg-status-approved/5'
                      : isActive ? 'border-brand-yellow/40 bg-brand-yellow/5' : 'border-white/10 bg-white/5'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-brand-white">
                      {q.quote_number}
                      {q.label ? <span className="ml-2 font-normal text-white/60">· {q.label}</span> : null}
                      {q.customer_response === 'accepted' ? <span className="ml-2 text-xs font-bold text-status-approved">✓ ACCEPTED</span> : null}
                      {q.customer_response === 'declined' ? <span className="ml-2 text-xs font-bold text-white/40">DECLINED</span> : null}
                    </p>
                    <p className="text-xs text-white/50">
                      {st}
                      {q.total_inc_vat ? ` · ${formatGBP(q.total_inc_vat)}` : ' · not priced'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => navigate(`/pc/surveyor/job/${id}/${q.engine === 'v2' ? 'quote-v2' : 'quote'}/${q.id}`)}
                      className="rounded-lg border border-white/15 px-2.5 py-1 text-xs font-bold text-white/80 hover:bg-white/5"
                    >
                      Edit
                    </button>
                    {hasPdf && (
                      <>
                        <button
                          onClick={() => viewDoc(`quote-${q.quote_number}`, `Quote ${q.quote_number}`)}
                          className="rounded-lg border border-white/15 px-2.5 py-1 text-xs font-bold text-white/80 hover:bg-white/5"
                        >
                          View PDF
                        </button>
                        <button
                          onClick={() => downloadDoc(`quote-${q.quote_number}`, `Quote ${q.quote_number}`)}
                          className="rounded-lg border border-white/15 px-2.5 py-1 text-xs font-bold text-white/80 hover:bg-white/5"
                        >
                          Download
                        </button>
                      </>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => setQuoteResponse(q.id, q.customer_response === 'accepted' ? null : 'accepted')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold disabled:opacity-50 ${q.customer_response === 'accepted' ? 'bg-status-approved text-brand-black' : 'border border-status-approved/40 text-status-approved hover:bg-status-approved/10'}`}
                    >
                      {q.customer_response === 'accepted' ? '✓ Accepted' : 'Mark accepted'}
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => setQuoteResponse(q.id, q.customer_response === 'declined' ? null : 'declined')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold disabled:opacity-50 ${q.customer_response === 'declined' ? 'bg-white/20 text-white' : 'border border-white/15 text-white/60 hover:bg-white/5'}`}
                    >
                      {q.customer_response === 'declined' ? 'Declined' : 'Decline'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
          <button
            onClick={() => navigate(`/pc/surveyor/job/${id}/quote/new`)}
            className="mt-3 w-full rounded-xl border-2 border-dashed border-brand-yellow/40 py-2.5 text-sm font-bold text-brand-yellow hover:bg-brand-yellow/10"
          >
            + Add another quote
          </button>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Documents */}
        <Card title="Documents">
          <div className="space-y-2">
            <DocRow label="Quote PDF" ready={hasQuotePdf} onView={() => viewDoc('quote-', 'Quote PDF')} onDownload={() => downloadDoc('quote-', 'Quote PDF')} />
            <DocRow label="Survey Report PDF" ready={hasReportPdf} onView={() => viewDoc('report-', 'Survey Report PDF')} onDownload={() => downloadDoc('report-', 'Survey Report PDF')} />
            <DocRow label="Scope of Works PDF" ready={hasScopePdf} onView={() => viewDoc('scope-', 'Scope of Works PDF')} onDownload={() => downloadDoc('scope-', 'Scope of Works PDF')} />
          </div>

          {reportStale && (
            <p className="mt-3 rounded-lg bg-status-pending/15 px-3 py-2 text-xs font-medium text-status-pending">
              ⚠ The survey has been edited since the report &amp; scope were built — rebuild them to match.
            </p>
          )}
          <button
            onClick={rebuildReport}
            disabled={busy}
            className="mt-3 w-full rounded-lg border border-brand-yellow py-2 text-xs font-bold text-brand-yellow disabled:opacity-40"
          >
            {busy ? 'Rebuilding…' : 'Rebuild report & scope from latest survey'}
          </button>

          <div className="mt-4 border-t border-white/10 pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/40">
              Customer quote link
            </p>
            {customerLink ? (
              <div className="space-y-2">
                <input
                  readOnly
                  value={customerLink}
                  onFocus={(e) => e.target.select()}
                  className="w-full truncate rounded-lg border border-white/15 bg-neutral-950 px-3 py-2 text-xs text-white/70 outline-none"
                />
                <div className="flex gap-2">
                  <button onClick={copyLink} className="flex-1 rounded-lg bg-brand-yellow py-2 text-xs font-bold text-brand-black">
                    {copied === true ? 'Copied ✓' : 'Copy link'}
                  </button>
                  <button onClick={() => window.open(customerLink, '_blank')} className="flex-1 rounded-lg border border-white/15 py-2 text-xs font-semibold text-brand-white">
                    Open
                  </button>
                </div>
                <p className="text-xs text-white/40">
                  Login-free link to the quote PDF — this is what GHL/WhatsApp sends.
                </p>
              </div>
            ) : (
              <button
                onClick={getCustomerLink}
                disabled={linkBusy || !hasQuotePdf}
                className="w-full rounded-lg border border-brand-yellow py-2 text-xs font-bold text-brand-yellow disabled:opacity-40"
              >
                {linkBusy ? 'Generating…' : 'Get shareable customer link'}
              </button>
            )}
          </div>
        </Card>

        {/* Quote breakdown */}
        <Card title={`Quote ${quote?.quote_number ? `· ${quote.quote_number}` : ''}`}>
          {lines.length === 0 ? (
            <p className="text-sm text-white/50">No quote lines.</p>
          ) : (
            <>
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-white/5">
                  {lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-2 text-brand-white">
                        {l.description}
                        <span className="text-white/40"> × {l.quantity} {l.unit}</span>
                      </td>
                      <td className="py-2 text-right font-semibold text-brand-white">{formatGBP(lineTotal(l))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {quote && (
                <div className="mt-3 space-y-1 border-t border-white/10 pt-3 text-sm">
                  <Row label="Subtotal" value={formatGBP(quote.subtotal)} />
                  <Row label={`VAT (${quote.vat_rate}%)`} value={formatGBP(quote.vat_amount)} />
                  <Row label="Total inc VAT" value={formatGBP(quote.total_inc_vat)} bold />
                  <Row label="Valid until" value={quote.valid_until ? new Date(quote.valid_until).toLocaleDateString('en-GB') : '—'} />
                </div>
              )}
            </>
          )}
        </Card>

        {/* Survey findings */}
        <Card title="Survey Findings">
          <Detail label="Damp type(s)" value={(survey.damp_type || []).map((x) => lbl(DAMP_TYPES, x)).join(', ') || '—'} />
          <Detail label="Severity" value={lbl(SEVERITIES, survey.severity)} />
          <Detail label="Urgency" value={lbl(URGENCIES, survey.urgency)} />
          <Detail label="Primary cause" value={survey.primary_cause || '—'} />
          <Detail label="Summary (customer)" value={survey.summary_findings || '—'} />
          <Detail label="Technical findings" value={survey.technical_findings || '—'} />
          <Detail
            label="Walkthrough video"
            value={
              survey.video_path
                ? 'Uploaded in-app ✓'
                : survey.video_sent_at
                  ? `Sent on WhatsApp ✓  ${fmtDateTime(survey.video_sent_at)}`
                  : 'Not provided yet'
            }
          />
          {survey.video_path && (
            <div className="mt-1 flex flex-wrap gap-3">
              <button
                onClick={async () => {
                  const { data, error } = await supabase.storage
                    .from(BUCKET).createSignedUrl(survey.video_path, 3600)
                  if (error) return setError(error.message)
                  window.open(data.signedUrl, '_blank')
                }}
                className="text-sm font-semibold text-brand-yellow hover:underline"
              >
                ▶ View walkthrough video
              </button>
              <button
                onClick={async () => {
                  const ext = survey.video_path.split('.').pop() || 'mp4'
                  const name = `${(job.customer_name || 'Customer').replace(/[\\/:*?"<>|]+/g, '').trim()} - Walkthrough Video.${ext}`
                  const { data, error } = await supabase.storage
                    .from(BUCKET).createSignedUrl(survey.video_path, 3600, { download: name })
                  if (error) return setError(error.message)
                  window.open(data.signedUrl, '_blank')
                }}
                className="text-sm font-semibold text-brand-yellow hover:underline"
              >
                ↓ Download video
              </button>
            </div>
          )}
        </Card>

        {/* Recommendations */}
        <Card title="Works Required (from surveyor)">
          {(survey.recommendations || []).length === 0 ? (
            <p className="text-sm text-white/50">None specified yet.</p>
          ) : (
            <ol className="space-y-2.5">
              {survey.recommendations.map((r, i) => (
                <li key={i} className="text-sm">
                  <p className="font-semibold text-brand-white">
                    {i + 1}. {r.work_item}
                    {r.is_damp_proofing && <span className="ml-2 rounded bg-brand-yellow/20 px-1.5 text-xs font-bold text-brand-yellow">DAMP</span>}
                    {r.quantity !== '' && r.quantity != null && (
                      <span className="font-normal text-white/40"> · {r.quantity} {r.unit || ''}</span>
                    )}
                    {r.urgency && <span className="font-normal text-white/40"> · {r.urgency}</span>}
                  </p>
                  {r.specification && <p className="mt-0.5 text-white/60">{r.specification}</p>}
                </li>
              ))}
            </ol>
          )}
        </Card>

        {/* Estimated materials */}
        <Card title="Estimated Materials">
          {(survey.materials || []).length === 0 ? (
            <p className="text-sm text-white/50">None recorded.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {survey.materials.map((m, i) => (
                <li key={i} className="flex items-center justify-between gap-3">
                  <span className="text-brand-white">{m.item}</span>
                  <span className="shrink-0 text-white/60">
                    {[m.quantity, m.unit].filter(Boolean).join(' ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Room readings */}
      <Card title="Room-by-Room Readings" className="mt-6">
        {(survey.room_readings || []).length === 0 ? (
          <p className="text-sm text-white/50">No readings recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-white/50">
                <tr>
                  <th className="py-2 pr-3">Room</th>
                  <th className="py-2 pr-3">Moisture %</th>
                  <th className="py-2 pr-3">Reading</th>
                  <th className="py-2 pr-3">Material</th>
                  <th className="py-2 pr-3">RH %</th>
                  <th className="py-2 pr-3">Temp °C</th>
                  <th className="py-2 pr-3">Condition</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-white/80">
                {survey.room_readings.map((r, i) => (
                  <tr key={i}>
                    <td className="py-2 pr-3 font-semibold text-brand-white">{r.name || '—'}</td>
                    <td className="py-2 pr-3">{r.moisture_reading ?? '—'}</td>
                    <td className="py-2 pr-3">{lbl(READING_TYPES, r.reading_type)}</td>
                    <td className="py-2 pr-3">{lbl(MATERIALS, r.material)}</td>
                    <td className="py-2 pr-3">{r.relative_humidity ?? '—'}</td>
                    <td className="py-2 pr-3">{r.temperature ?? '—'}</td>
                    <td className="py-2 pr-3">{lbl(ROOM_CONDITIONS, r.condition)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* External inspection */}
      <Card title="External Inspection" className="mt-6">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-white/50">
              <tr>
                <th className="py-2 pr-3">Element</th>
                <th className="py-2 pr-3">Condition</th>
                <th className="py-2 pr-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-white/80">
              {EXTERNAL_ITEMS.map((it) => {
                const v = (survey.externals || {})[it.key] || {}
                return (
                  <tr key={it.key}>
                    <td className="py-2 pr-3 font-semibold text-brand-white">{it.label}</td>
                    <td className="py-2 pr-3">{lbl(EXTERNAL_CONDITIONS, v.condition)}</td>
                    <td className="py-2 pr-3">{v.notes || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {survey.externals?.general_notes && (
          <div className="mt-4 border-t border-white/10 pt-3">
            <p className="text-xs uppercase tracking-wider text-white/40">General external notes</p>
            <p className="mt-1 text-sm text-white/80">{survey.externals.general_notes}</p>
          </div>
        )}
      </Card>

      {/* Photos */}
      <Card title={`Photos (${photos.length})`} className="mt-6">
        {photos.length === 0 ? (
          <p className="text-sm text-white/50">No photos.</p>
        ) : (
          <>
          <div className="mb-3 flex justify-end">
            <button
              onClick={downloadAllPhotos}
              disabled={busy}
              className="rounded-lg border border-brand-yellow px-3 py-1.5 text-xs font-bold text-brand-yellow disabled:opacity-40"
            >
              {busy ? 'Preparing…' : `Download all (${photos.length}) as zip`}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p) => (
              <div key={p.id} className="overflow-hidden rounded-xl border border-white/10">
                {p.thumbUrl ? (
                  <button
                    type="button"
                    onClick={() => setLightbox(p)}
                    className="group relative block w-full"
                    title="Click to view full image"
                  >
                    <img src={p.thumbUrl} alt={p.caption || p.room_name} className="h-32 w-full object-cover transition group-hover:opacity-90" />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-xs font-semibold text-white opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100">
                      View full image
                    </span>
                  </button>
                ) : (
                  <div className="flex h-32 items-center justify-center"><Spinner light /></div>
                )}
                <p className="px-2 py-1.5 text-xs text-white/60">
                  <span className="font-semibold text-white/80">{p.room_name}</span>
                  {p.caption ? ` — ${p.caption}` : ''}
                </p>
              </div>
            ))}
          </div>
          </>
        )}
      </Card>

      {/* Audit log */}
      <Card title="Audit Log" className="mt-6">
        {audit.length === 0 ? (
          <p className="text-sm text-white/50">No activity.</p>
        ) : (
          <ul className="divide-y divide-white/5 text-sm">
            {audit.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-4 py-2">
                <span className="text-white/80">
                  <span className="font-semibold text-brand-white">{ACTION_LABEL[a.action] || a.action}</span>
                  {a.detail && a.detail.includes(':') && (
                    <span className="text-white/50"> — {a.detail.split(':').slice(1).join(':').trim()}</span>
                  )}
                  <span className="text-white/40"> · {profilesById[a.user_id]?.full_name || 'Someone'}</span>
                </span>
                <time className="shrink-0 text-xs text-white/40">{fmtDateTime(a.created_at)}</time>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Full-size photo lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-4"
          onClick={() => setLightbox(null)}
        >
          <div className="absolute right-4 top-4 flex gap-2" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => downloadPhoto(lightbox)}
              className="rounded-full bg-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-black hover:brightness-95"
            >
              ↓ Download
            </button>
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/20"
            >
              ✕ Close
            </button>
          </div>
          <img
            src={lightbox.viewUrl}
            alt={lightbox.caption || lightbox.room_name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded-lg object-contain"
          />
          <p className="mt-3 max-w-2xl text-center text-sm text-white/80">
            <span className="font-semibold text-white">{lightbox.room_name}</span>
            {lightbox.caption ? ` — ${lightbox.caption}` : ''}
          </p>
        </div>
      )}

      {/* Guarantee certificate */}
      <GuaranteePanel job={job} survey={survey} lines={lines} onJobUpdate={load} />

      {/* Danger zone */}
      <div className="mt-8 rounded-xl border border-status-declined/30 bg-status-declined/5 p-5">
        <p className="text-sm font-bold text-status-declined">Delete this job</p>
        <p className="mt-1 text-sm text-white/50">
          Permanently removes the survey, photos, quote and all generated documents. This cannot be undone.
        </p>
        <button
          onClick={() => setConfirmDelete(true)}
          disabled={busy}
          className="mt-3 rounded-lg border border-status-declined px-4 py-2 text-sm font-bold text-status-declined active:bg-status-declined/10 disabled:opacity-40"
        >
          Delete job
        </button>
      </div>

      {/* Delete confirmation */}
      {confirmDelete && (
        <Modal title="Delete job permanently?" onClose={() => !busy && setConfirmDelete(false)}>
          <p className="mb-3 text-sm text-white/70">
            <span className="font-semibold text-brand-white">{job.job_number}</span> — {job.customer_name}
          </p>
          <p className="mb-5 text-sm text-white/60">
            This permanently deletes the survey, every photo, the quote and all generated
            documents. It <span className="font-semibold text-brand-white">cannot be undone</span>.
            The booking in GHL is not affected.
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => setConfirmDelete(false)}
              disabled={busy}
              className="flex-1 rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={deleteJob}
              disabled={busy}
              className="flex-1 rounded-xl bg-status-declined py-3 text-sm font-bold text-white disabled:opacity-60"
            >
              {busy ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </Modal>
      )}

      {/* Reject modal */}
      {rejecting && (
        <Modal title="Reject quote" onClose={() => setRejecting(false)}>
          <p className="mb-3 text-sm text-white/60">
            The surveyor will see this reason and can revise the quote.
          </p>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            placeholder="e.g. PIV not needed — remove and re-quote."
            className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-brand-white outline-none focus:border-brand-yellow"
          />
          <div className="mt-5 flex gap-3">
            <button onClick={() => setRejecting(false)} disabled={busy} className="flex-1 rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white disabled:opacity-50">Cancel</button>
            <button onClick={reject} disabled={busy} className="flex-1 rounded-xl bg-status-declined py-3 text-sm font-bold text-white disabled:opacity-60">
              {busy ? 'Rejecting…' : 'Reject quote'}
            </button>
          </div>
        </Modal>
      )}

      {/* Send confirm modal */}
      {confirmSend && (
        <Modal title="Send quote to customer?" onClose={() => setConfirmSend(false)}>
          <p className="text-sm text-white/60">
            Send {quote?.quote_number} ({formatGBP(quote?.total_inc_vat)}) to{' '}
            <span className="font-semibold text-brand-white">{job.customer_name}</span> at{' '}
            <span className="font-semibold text-brand-white">{job.customer_email}</span>?
          </p>
          <p className="mt-2 text-xs text-white/40">
            The quote PDF goes from propertycare@hubbgroupltd.co.uk and the job moves to Quote sent.
          </p>
          <div className="mt-5 flex gap-3">
            <button onClick={() => setConfirmSend(false)} disabled={busy} className="flex-1 rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white disabled:opacity-50">Cancel</button>
            <button onClick={sendToCustomer} disabled={busy} className="flex-1 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-60">
              {busy ? 'Sending…' : 'Send'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function ApprovalPanel({ job, quote, reviewerName, submitterName, busy, onApprove, onStartReject, onSend }) {
  if (job.status === 'quote_pending_approval') {
    return (
      <div className="mt-6 rounded-xl border border-status-pending/40 bg-status-pending/10 p-5">
        <p className="text-sm font-semibold text-status-pending">Awaiting your approval</p>
        <p className="mt-1 text-sm text-white/60">
          Submitted by {submitterName || '—'} on {fmtDateTime(quote?.submitted_for_approval_at)}.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button onClick={onApprove} disabled={busy} className="rounded-xl bg-status-approved px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
            ✓ Approve Quote
          </button>
          <button onClick={onStartReject} disabled={busy} className="rounded-xl border border-status-declined/50 px-6 py-3 text-sm font-bold text-status-declined disabled:opacity-60">
            ✕ Reject
          </button>
        </div>
      </div>
    )
  }
  if (job.status === 'quote_approved') {
    return (
      <div className="mt-6 rounded-xl border border-status-approved/40 bg-status-approved/10 p-5">
        <p className="text-sm font-semibold text-status-approved">
          Approved{reviewerName ? ` by ${reviewerName}` : ''} on {fmtDateTime(quote?.approved_at)}
        </p>
        <p className="mt-1 text-sm text-white/60">Ready to send to {job.customer_email}.</p>
        <button onClick={onSend} disabled={busy} className="mt-4 rounded-xl bg-brand-yellow px-6 py-3 text-sm font-bold text-brand-black disabled:opacity-60">
          Send to Customer
        </button>
      </div>
    )
  }
  if (job.status === 'quote_rejected') {
    return (
      <div className="mt-6 rounded-xl border border-status-declined/40 bg-status-declined/10 p-5">
        <p className="text-sm font-semibold text-status-declined">
          Rejected{reviewerName ? ` by ${reviewerName}` : ''} on {fmtDateTime(quote?.rejected_at)}
        </p>
        {quote?.rejection_reason && <p className="mt-1 text-sm text-white/70">{quote.rejection_reason}</p>}
        <p className="mt-1 text-xs text-white/40">Returned to the surveyor to revise.</p>
      </div>
    )
  }
  if (['quote_sent', 'accepted', 'declined'].includes(job.status)) {
    return (
      <div className="mt-6 rounded-xl border border-status-sent/40 bg-status-sent/10 p-5">
        <p className="text-sm font-semibold text-status-sent">
          Sent to {job.customer_email} on {fmtDateTime(quote?.sent_to_customer_at)}
        </p>
        {quote?.customer_response && (
          <p className="mt-1 text-sm text-white/70">Customer {quote.customer_response} on {fmtDateTime(quote.customer_responded_at)}.</p>
        )}
      </div>
    )
  }
  return null
}

function Card({ title, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-white/10 bg-white/5 p-5 ${className}`}>
      <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-white/50">{title}</h2>
      {children}
    </section>
  )
}
function Detail({ label, value }) {
  return (
    <div className="mb-3 last:mb-0">
      <p className="text-xs font-semibold uppercase tracking-wider text-white/40">{label}</p>
      <p className="text-sm text-brand-white">{value}</p>
    </div>
  )
}
function Row({ label, value, bold }) {
  return (
    <div className="flex justify-between">
      <span className="text-white/60">{label}</span>
      <span className={bold ? 'font-bold text-brand-white' : 'font-semibold text-brand-white'}>{value}</span>
    </div>
  )
}
function DocRow({ label, ready, onView, onDownload }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-neutral-950 px-4 py-3">
      <span className="text-sm font-semibold text-brand-white">
        {ready ? '✓' : '○'} {label}
      </span>
      <div className="flex shrink-0 gap-2">
        <button
          onClick={onView}
          disabled={!ready}
          className="rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-brand-black disabled:opacity-30"
        >
          View
        </button>
        <button
          onClick={onDownload}
          disabled={!ready}
          className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold text-brand-white disabled:opacity-30"
        >
          Download
        </button>
      </div>
    </div>
  )
}
function BackLink({ onClick }) {
  return (
    <button onClick={onClick} className="text-sm font-semibold text-brand-yellow hover:underline">
      ← All Jobs
    </button>
  )
}
function Modal({ title, children, onClose }) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-neutral-900 p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-3 text-lg font-bold text-brand-white">{title}</h2>
        {children}
      </div>
    </div>
  )
}

// ── Remedial works: office schedules an engineer + watches their progress ──
function WorksAdminPanel({ job, onUpdate }) {
  const [engineers, setEngineers] = useState([])
  const [updates, setUpdates] = useState([])
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    supabase.from('pc_profiles').select('id, full_name').eq('role', 'engineer').then(({ data }) => setEngineers(data || []))
    supabase.from('works_updates').select('*').eq('job_id', job.id).order('created_at', { ascending: false }).then(({ data }) => setUpdates(data || []))
  }, [job.id])
  async function save(patch) { setSaving(true); await supabase.from('survey_jobs').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', job.id); setSaving(false); onUpdate?.() }
  const inputCls = 'rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-sm text-brand-white outline-none focus:border-brand-yellow'
  return (
    <div className="mt-6 rounded-xl border border-white/10 bg-neutral-900 p-5">
      <h3 className="text-sm font-bold uppercase tracking-wide text-white/50">Remedial works</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-white/50">Engineer
          <select value={job.assigned_engineer_id || ''} onChange={(e) => save({ assigned_engineer_id: e.target.value || null })} className={`mt-1 block w-full ${inputCls}`}>
            <option value="">— Unassigned —</option>
            {engineers.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </select>
        </label>
        <label className="text-xs text-white/50">Status
          <select value={job.works_status || ''} onChange={(e) => save({ works_status: e.target.value || null })} className={`mt-1 block w-full ${inputCls}`}>
            <option value="">Scheduled</option><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="complete">Complete</option>
          </select>
        </label>
        <label className="text-xs text-white/50">Start date
          <input type="date" defaultValue={job.works_start_date || ''} onBlur={(e) => save({ works_start_date: e.target.value || null })} className={`mt-1 block w-full ${inputCls}`} />
        </label>
        <label className="text-xs text-white/50">Days on site
          <input type="number" min="1" defaultValue={job.works_days || ''} onBlur={(e) => save({ works_days: e.target.value ? Number(e.target.value) : null })} className={`mt-1 block w-full ${inputCls}`} />
        </label>
      </div>
      {saving && <p className="mt-2 text-xs text-white/40">Saving…</p>}
      {updates.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-white/50">Engineer updates</p>
          <div className="mt-2 space-y-2">
            {updates.map((u) => (
              <div key={u.id} className={`rounded-lg border p-3 ${u.is_completion ? 'border-status-approved/40 bg-status-approved/5' : 'border-white/10 bg-white/5'}`}>
                <div className="flex items-center justify-between"><span className="text-xs text-white/50">{new Date(u.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>{u.is_completion ? <span className="text-xs font-bold text-status-approved">COMPLETION</span> : u.percent_complete != null ? <span className="text-xs text-brand-yellow">{u.percent_complete}%</span> : null}</div>
                {u.note && <p className="mt-1 text-sm text-brand-white">{u.note}</p>}
                {Array.isArray(u.photos) && u.photos.length > 0 && <WorksPhotos paths={u.photos} />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
function WorksPhotos({ paths }) {
  const [urls, setUrls] = useState([])
  useEffect(() => { Promise.all(paths.map((p) => supabase.storage.from('survey-files').createSignedUrl(p, 3600).then((r) => r.data?.signedUrl).catch(() => null))).then((r) => setUrls(r.filter(Boolean))) }, [paths])
  return <div className="mt-2 flex flex-wrap gap-2">{urls.map((u, i) => <img key={i} src={u} alt="" className="h-16 w-16 rounded object-cover" />)}</div>
}

const feeLabel = (job) => { const ex = job.survey_fee_ex_vat != null ? Number(job.survey_fee_ex_vat) : 399; return `£${(ex * 1.2).toFixed(2)} inc VAT${job.survey_fee_ex_vat != null ? `, ${job.survey_fee_note || 'adjusted'}` : ''}` }

// What to charge for the survey fee: the standard £399 + VAT, or a different amount with a reason.
export function SurveyFeeSheet({ job, onSend, onClose }) {
  const [mode, setMode] = useState(job.survey_fee_ex_vat != null && Number(job.survey_fee_ex_vat) !== 399 ? 'custom' : 'standard')
  const [amount, setAmount] = useState(job.survey_fee_ex_vat != null ? String(job.survey_fee_ex_vat) : '')
  const [note, setNote] = useState(job.survey_fee_note || '')
  const ex = mode === 'standard' ? 399 : Number(amount) || 0
  const cls = 'w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-sm text-brand-white outline-none focus:border-brand-yellow'
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-neutral-900 p-5" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold text-brand-white">Request the survey fee</h2>
        <p className="mt-1 text-sm text-white/60">The customer gets "your report is ready" with a payment link for the amount below. Skip this for insurer-paid jobs.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button onClick={() => setMode('standard')} className={`rounded-xl px-3 py-3 text-sm font-bold ${mode === 'standard' ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>Standard £399 + VAT</button>
          <button onClick={() => setMode('custom')} className={`rounded-xl px-3 py-3 text-sm font-bold ${mode === 'custom' ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>Different amount</button>
        </div>
        {mode === 'custom' && (
          <div className="mt-3 space-y-2">
            <label className="block text-xs text-white/60">Amount ex VAT (£)<input type="number" inputMode="decimal" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${cls} mt-1`} autoFocus /></label>
            <label className="block text-xs text-white/60">Reason (goes on the Xero invoice line)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Returning customer discount" className={`${cls} mt-1`} /></label>
          </div>
        )}
        <p className="mt-3 text-sm text-white/80">Customer pays <b className="text-brand-white">£{(ex * 1.2).toFixed(2)}</b> inc VAT{job.survey_fee_link && ((job.survey_fee_ex_vat ?? 399) !== ex) ? '. The old payment link will be replaced.' : ''}</p>
        <div className="mt-5 flex gap-3">
          <button onClick={onClose} className="flex-1 rounded-xl border border-white/20 py-2.5 text-sm font-semibold text-brand-white">Cancel</button>
          <button disabled={ex <= 0} onClick={() => onSend(mode === 'standard' ? null : ex, mode === 'standard' ? null : note)} className="flex-1 rounded-xl bg-brand-yellow py-2.5 text-sm font-bold text-brand-black disabled:opacity-40">Send request</button>
        </div>
      </div>
    </div>
  )
}
