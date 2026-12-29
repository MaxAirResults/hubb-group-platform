import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import Spinner from '../../../components/Spinner'
import {
  GROUPS, gbp, gbpP, toPence, lineTotalPence, totalsPence, unitShort, unitLabel, unitPlural, sheetPrice, lineMaths, gbpInc,
  QUOTE_STATUS, quoteStatus, cachePriceList, cachedPriceList, cacheDraft, cachedDraft, queueOp, flushOps, pendingOps, isNetworkError,
} from '../../../lib/pricelist'

const BUCKET = 'survey-files'
const STAFF = ['admin', 'owner', 'manager']
const ROOMS = ['Kitchen', 'Bathroom', 'Living room', 'Bedroom 1', 'Bedroom 2', 'Hallway', 'Landing', 'Utility', 'External wall', 'Whole house']
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)
const guessGroup = (category) => (['plastering', 'redecorating', 'add_ons', 'other'].includes(category) ? 'making_good' : 'cause')

// The on-site quote generator. Phone first: tap items, set a quantity, see the
// total move, review, show the PDF, send. Prices come off the list and cannot
// be changed here by a surveyor (the database enforces that too).
export default function QuoteV2() {
  const { id, quoteId } = useParams()
  const navigate = useNavigate()
  const { user, role } = useAuth()
  const isStaff = STAFF.includes(role)
  const backPath = isStaff ? `/office/surveys/job/${id}` : `/pc/surveyor/job/${id}`

  const [job, setJob] = useState(null)
  const [quote, setQuote] = useState(null)
  const [lines, setLines] = useState([])
  const [items, setItems] = useState([])
  const [cats, setCats] = useState([])
  const [settings, setSettings] = useState({ deposit_pct: 20, quote_valid_days: 30, quote_signoff_limit: null })
  const [surveyorName, setSurveyorName] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('items')
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState('all')
  const [sheet, setSheet] = useState(null)        // line id being edited
  const [customSheet, setCustomSheet] = useState(false)
  const [editCustomer, setEditCustomer] = useState(false)
  const [pdf, setPdf] = useState(null)             // { url, blob }
  const [sendSheet, setSendSheet] = useState(false)
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [pending, setPending] = useState(pendingOps().length)
  const linesRef = useRef(lines); useEffect(() => { linesRef.current = lines }, [lines])

  const say = (m) => { setToast(m); setTimeout(() => setToast(''), 3500) }

  // ── Offline awareness ────────────────────────────────────────────
  useEffect(() => {
    const up = async () => { setOnline(true); const n = await flushOps(supabase); setPending(pendingOps().length); if (n) say(`Back online - ${n} change${n === 1 ? '' : 's'} saved`) }
    const down = () => setOnline(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])

  // ── Load ─────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    try {
      const { data: j, error: jErr } = await supabase.from('survey_jobs').select('*').eq('id', id).single()
      if (jErr) throw jErr
      setJob(j)
      const [{ data: its }, { data: cs }, { data: st }, { data: who }] = await Promise.all([
        supabase.from('pricing_templates').select('*').eq('active', true).order('sort').order('description'),
        supabase.from('price_categories').select('*').eq('active', true).order('sort'),
        supabase.from('pc_settings').select('deposit_pct, quote_valid_days, quote_signoff_limit').maybeSingle(),
        j.assigned_surveyor_id ? supabase.from('pc_profiles').select('full_name').eq('id', j.assigned_surveyor_id).maybeSingle() : Promise.resolve({ data: null }),
      ])
      const s = st || { deposit_pct: 20, quote_valid_days: 30, quote_signoff_limit: null }
      setItems(its || []); setCats(cs || []); setSettings(s); setSurveyorName(who?.full_name || '')
      cachePriceList({ items: its || [], cats: cs || [], settings: s })

      let q = null
      if (quoteId && quoteId !== 'new') {
        const { data } = await supabase.from('quotes').select('*').eq('id', quoteId).maybeSingle()
        q = data && data.job_id === id ? data : null
      } else if (quoteId !== 'new') {
        const { data } = await supabase.from('quotes').select('*').eq('job_id', id).eq('engine', 'v2').order('created_at', { ascending: false }).limit(1).maybeSingle()
        q = data
      }
      if (!q) {
        // Allocate the next QT number; retry on a collision.
        let start = 300
        try { const { data: num } = await supabase.rpc('generate_quote_number'); const m = String(num || '').match(/(\d+)\s*$/); if (m) start = Math.max(300, parseInt(m[1], 10)) } catch { /* fall back */ }
        const year = new Date().getFullYear()
        for (let n = start; n < start + 300 && !q; n++) {
          const { data: created, error: insErr } = await supabase.from('quotes').insert({
            job_id: id, quote_number: `QT-${year}-${String(n).padStart(4, '0')}`, engine: 'v2', vat_rate: 20,
            valid_days: s.quote_valid_days || 30, deposit_pct: s.deposit_pct ?? 20, created_by: user?.id,
          }).select().single()
          if (!insErr) q = created
        }
        if (!q) throw new Error('Could not allocate a quote number')
        navigate(`${isStaff ? '/pc/surveyor' : '/pc/surveyor'}/job/${id}/quote-v2/${q.id}`, { replace: true })
      }
      setQuote(q)
      const { data: ls } = await supabase.from('quote_lines').select('*').eq('quote_id', q.id).order('sort_order')
      setLines(ls || [])
      cacheDraft(id, { job: j, quote: q, lines: ls || [] })
      setError('')
    } catch (e) {
      const c = cachedPriceList(); const d = cachedDraft(id)
      if (isNetworkError(e) && c && d) {
        setItems(c.items); setCats(c.cats); setSettings(c.settings)
        setJob(d.job); setQuote(d.quote); setLines(d.lines); setError('')
        say('No signal - working from the copy on this phone')
      } else if (isNetworkError(e) && c) { setItems(c.items); setCats(c.cats); setSettings(c.settings); setError('No signal and this quote has not been opened on this phone before.') }
      else setError(e.message)
    } finally { setLoading(false) }
  }, [id, quoteId, isStaff, navigate, user?.id])
  useEffect(() => { load() }, [load])

  // ── Derived ──────────────────────────────────────────────────────
  const depositPct = quote?.deposit_pct ?? settings.deposit_pct ?? 20
  const totals = useMemo(() => totalsPence(lines, depositPct, toPence(quote?.discount_ex_vat)), [lines, depositPct, quote?.discount_ex_vat])
  const status = quoteStatus(quote)
  const sent = Boolean(quote?.sent_to_customer_at)
  const locked = sent && !isStaff
  const needsApproval = settings.quote_signoff_limit == null || totals.total > toPence(settings.quote_signoff_limit)
  const approved = Boolean(quote?.approved_at)
  const awaiting = Boolean(quote?.submitted_for_approval_at) && !approved && !quote?.rejected_at
  const toPrice = lines.filter((l) => l.office_to_price || l.unit_price == null)
  const discountBlocked = ['pending', 'declined'].includes(quote?.discount_status)
  const canSend = !sent && lines.length > 0 && !toPrice.length && (!needsApproval || approved) && !discountBlocked
  const [discountSheet, setDiscountSheet] = useState(false)
  const visibleItems = items.filter((i) => (cat === 'all' || i.category === cat) && (!search || `${i.description} ${i.specification || ''} ${i.code || ''}`.toLowerCase().includes(search.toLowerCase())))
  const catName = (slug) => cats.find((c) => c.slug === slug)?.name || slug

  // ── Line persistence (local first, then the database, queue if offline) ──
  const persist = async (line) => {
    const row = { ...line }; delete row._local; delete row.total
    const { error: e } = await supabase.from('quote_lines').upsert(row, { onConflict: 'id' })
    if (e) {
      if (isNetworkError(e)) { queueOp({ op: 'upsert', table: 'quote_lines', row }); setPending(pendingOps().length); return }
      say(e.message.replace(/^.*?:\s*(?=[A-Z])/, '')); load()
    } else {
      // the database settles the price and totals; pick them up quietly
      const { data } = await supabase.from('quotes').select('*').eq('id', quote.id).single(); if (data) setQuote(data)
    }
  }
  useEffect(() => { if (job && quote) cacheDraft(id, { job, quote, lines }) }, [id, job, quote, lines])
  const setLine = (lid, patch, save = true) => {
    const next = linesRef.current.map((l) => (l.id === lid ? { ...l, ...patch } : l))
    setLines(next)
    if (save) { const l = next.find((x) => x.id === lid); if (l) persist(l) }
  }
  const addItem = (item) => {
    if (locked) return
    if (item.unit_price == null) {
      // "Call office" / "At cost" items go on the quote unpriced, for the office to fill in
      const line = { id: uuid(), quote_id: quote.id, job_id: id, sort_order: lines.length, description: item.description, specification: item.sheet_note || item.specification || null, quantity: 1, unit: item.unit === 'fixed' ? 'each' : item.unit || 'each',
        unit_price: 0, min_charge: null, vat_rate: item.vat_rate ?? 20, price_item_id: null, group_key: guessGroup(item.category), office_to_price: true, location: null, note: null }
      setLines([...lines, line]); persist(line); setSheet(line.id); say('Added for the office to price'); return
    }
    const line = {
      id: uuid(), quote_id: quote.id, job_id: id, sort_order: lines.length, description: item.description, specification: item.specification || null,
      quantity: item.covers_qty != null ? Number(item.covers_qty) : 1, unit: item.unit || 'each', unit_price: item.unit_price, min_charge: item.min_charge, vat_rate: item.vat_rate ?? 20,
      covers_qty: item.covers_qty, extra_price: item.extra_price,
      price_item_id: item.id, group_key: guessGroup(item.category), office_to_price: false, location: null, note: null,
    }
    setLines([...lines, line]); persist(line); setSheet(line.id)
  }
  const addCustom = (name, group) => {
    const line = { id: uuid(), quote_id: quote.id, job_id: id, sort_order: lines.length, description: name, specification: null, quantity: 1, unit: 'each',
      unit_price: 0, min_charge: null, vat_rate: 20, price_item_id: null, group_key: group, office_to_price: true, location: null, note: null }
    setLines([...lines, line]); persist(line); setCustomSheet(false); setSheet(line.id)
  }
  const removeLine = async (lid) => {
    setLines(lines.filter((l) => l.id !== lid)); setSheet(null)
    const { error: e } = await supabase.from('quote_lines').delete().eq('id', lid)
    if (e && isNetworkError(e)) { queueOp({ op: 'delete', table: 'quote_lines', id: lid }); setPending(pendingOps().length) }
    else { const { data } = await supabase.from('quotes').select('*').eq('id', quote.id).single(); if (data) setQuote(data) }
  }
  const saveCustomer = async (patch) => {
    const { error: e } = await supabase.from('survey_jobs').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
    if (e) return say(e.message)
    setJob({ ...job, ...patch }); setEditCustomer(false)
  }

  // ── Actions ──────────────────────────────────────────────────────
  const api = async (body) => {
    const { data: { session } } = await supabase.auth.getSession()
    const r = await fetch('/api/pc/send-quote', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Something went wrong')
    return j
  }
  const buildPdf = async () => {
    setBusy('pdf')
    try {
      const doc = (await import('../../../lib/pdf/quoteV2Pdf')).generateQuoteV2Pdf({ job, quote: { ...quote, deposit_pct: depositPct }, lines, surveyorName, settings, items })
      const blob = doc.output('blob')
      const path = `${id}/documents/quote-${quote.quote_number}.pdf`
      const { error: e } = await supabase.storage.from(BUCKET).upload(path, blob, { upsert: true, contentType: 'application/pdf' })
      if (e && !isNetworkError(e)) throw e
      if (!e) await supabase.from('quotes').update({ pdf_path: path }).eq('id', quote.id)
      setPdf({ url: URL.createObjectURL(blob), blob })
    } catch (e) { say(e.message) } finally { setBusy('') }
  }
  const submit = async () => { setBusy('submit'); try { await api({ quoteId: quote.id, action: 'submit' }); say('Sent to the office for approval'); await load() } catch (e) { say(e.message) } finally { setBusy('') } }
  const send = async (to) => {
    setBusy('send')
    try {
      const doc = (await import('../../../lib/pdf/quoteV2Pdf')).generateQuoteV2Pdf({ job, quote: { ...quote, deposit_pct: depositPct }, lines, surveyorName, settings, items })
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(`${id}/documents/quote-${quote.quote_number}.pdf`, doc.output('blob'), { upsert: true, contentType: 'application/pdf' })
      if (upErr) throw new Error('Could not save the PDF - check the signal and try again')
      await api({ quoteId: quote.id, action: 'send', to })
      setSendSheet(false); say(`Quote emailed to ${to}`); await load()
    } catch (e) { say(e.message) } finally { setBusy('') }
  }
  const respond = async (r) => { setBusy('respond'); try { const res = await api({ quoteId: quote.id, action: 'respond', response: r }); say(r === 'accepted' ? (res.works ? 'Accepted - the works are on the board' : 'Marked accepted') : r ? 'Marked declined' : 'Cleared'); await load() } catch (e) { say(e.message) } finally { setBusy('') } }
  const approve = async () => {
    setBusy('approve')
    const { error: e } = await supabase.from('quotes').update({ reviewed_by: user.id, approved_at: new Date().toISOString(), rejected_at: null, rejection_reason: null }).eq('id', quote.id)
    if (e) say(e.message); else { await supabase.from('survey_jobs').update({ status: 'quote_approved', updated_at: new Date().toISOString() }).eq('id', id); say('Approved'); await load() }
    setBusy('')
  }

  if (loading) return <div className="flex min-h-full items-center justify-center bg-neutral-950"><Spinner light /></div>
  if (error || !job || !quote) return <div className="mx-auto max-w-md px-5 pt-8 text-brand-white"><button onClick={() => navigate(backPath)} className="text-sm font-semibold text-brand-yellow">← Back</button><p className="mt-6 rounded-xl border border-status-declined/30 bg-status-declined/10 p-5 text-center text-sm text-status-declined">{error || 'Quote not found.'}</p></div>

  const st = QUOTE_STATUS[status] || QUOTE_STATUS.draft
  const editing = sheet ? lines.find((l) => l.id === sheet) : null

  return (
    <div className="flex min-h-full flex-col bg-neutral-950 text-brand-white">
      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-neutral-950/95 px-4 pb-2 backdrop-blur" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}>
        <div className="flex items-center justify-between gap-2">
          <button onClick={() => navigate(backPath)} className="py-2 text-sm font-semibold text-brand-yellow">← Back</button>
          <div className="flex items-center gap-2 text-xs">
            {!online && <span className="rounded-full bg-status-pending px-2 py-0.5 font-bold text-white">Offline</span>}
            {online && pending > 0 && <span className="rounded-full bg-white/15 px-2 py-0.5 font-semibold">{pending} to sync</span>}
            <span className={`rounded-full px-2.5 py-0.5 font-bold ${st.cls}`}>{st.label}</span>
          </div>
        </div>
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-yellow">{quote.quote_number}</p>
            <h1 className="text-lg font-extrabold leading-tight">{job.customer_name}</h1>
          </div>
          <p className="text-right text-xs text-white/50">{job.property_postcode}</p>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1">
          {[['items', 'Add items'], ['review', `Review${lines.length ? ` (${lines.length})` : ''}`]].map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-lg py-2 text-sm font-bold ${tab === k ? 'bg-brand-yellow text-brand-black' : 'text-white/70'}`}>{l}</button>
          ))}
        </div>
      </header>

      <main className="flex-1 px-4 pb-36 pt-3">
        {tab === 'items' ? (
          <>
            {locked && <p className="mb-3 rounded-xl border border-white/10 bg-white/5 p-3 text-center text-sm text-white/60">This quote has been sent. Items are locked.</p>}
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the price list" inputMode="search"
              className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base outline-none focus:border-brand-yellow" />
            <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
              <Chip active={cat === 'all'} onClick={() => setCat('all')}>All</Chip>
              {cats.map((c) => <Chip key={c.slug} active={cat === c.slug} onClick={() => setCat(c.slug)}>{c.name}</Chip>)}
            </div>
            <div className="mt-3 space-y-2">
              {visibleItems.length === 0 && <p className="rounded-xl border border-white/10 bg-white/5 p-5 text-center text-sm text-white/50">{items.length ? 'Nothing matches.' : 'The price list is empty. The office adds items under Surveys & quotes → Price list.'}</p>}
              {visibleItems.map((it) => {
                const n = lines.filter((l) => l.price_item_id === it.id).length
                const priced = it.unit_price != null
                return (
                  <button key={it.id} disabled={locked} onClick={() => addItem(it)}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left active:bg-white/10 disabled:opacity-60 ${n ? 'border-brand-yellow/50 bg-brand-yellow/5' : 'border-white/10 bg-white/5'}`}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-bold">{it.description}</p>
                      {it.specification && <p className="truncate text-xs text-white/50">{it.specification}</p>}
                      <p className="mt-0.5 text-xs text-white/40">{catName(it.category)}{it.notes === 'No discount' ? ' · no discount' : ''}</p>
                    </div>
                    <div className="text-right">
                      {(() => { const sp = sheetPrice(it); return priced
                        ? <><p className="text-base font-extrabold">{sp.price}</p>{sp.covers && <p className="text-[11px] text-white/50">{sp.covers}</p>}{sp.extra && <p className="text-[11px] text-brand-yellow/80">then {sp.extra}</p>}</>
                        : <p className="rounded-md bg-status-pending/20 px-2 py-1 text-[11px] font-bold text-status-pending">{sp.price}</p> })()}
                      {n > 0 && <p className="mt-1 text-[11px] font-bold text-brand-yellow">{n} on quote</p>}
                    </div>
                  </button>
                )
              })}
              {!locked && (
                <button onClick={() => setCustomSheet(true)} className="w-full rounded-xl border border-dashed border-white/25 p-4 text-sm font-semibold text-white/70 active:bg-white/10">
                  + Something not on the list (office to price)
                </button>
              )}
            </div>
          </>
        ) : (
          <Review job={job} quote={quote} lines={lines} totals={totals} depositPct={depositPct} status={status} isStaff={isStaff} locked={locked}
            needsApproval={needsApproval} approved={approved} awaiting={awaiting} toPrice={toPrice} canSend={canSend} busy={busy} catName={catName}
            onEditLine={(lid) => setSheet(lid)} onEditCustomer={() => setEditCustomer(true)} onPdf={buildPdf} onSubmit={submit} onSend={() => setSendSheet(true)} onDiscount={() => setDiscountSheet(true)}
            onRespond={respond} onApprove={approve} onAddMore={() => setTab('items')} onOrder={() => navigate(`/pc/surveyor/job/${id}/order/${quote.id}`)} />
        )}
      </main>

      {/* Running total */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-brand-black px-4 pt-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <div className="mx-auto flex max-w-md items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/50">{lines.length} item{lines.length === 1 ? '' : 's'} · inc VAT</p>
            <p className="text-2xl font-extrabold tabular">{gbpP(totals.total)}</p>
          </div>
          {tab === 'items'
            ? <button onClick={() => setTab('review')} disabled={!lines.length} className="rounded-xl bg-brand-yellow px-5 py-3 text-sm font-bold text-brand-black disabled:opacity-40">Review →</button>
            : <button onClick={() => setTab('items')} disabled={locked} className="rounded-xl border border-white/20 px-5 py-3 text-sm font-bold disabled:opacity-40">+ Add items</button>}
        </div>
      </div>

      {editing && <LineSheet line={editing} isStaff={isStaff} locked={locked} jobId={id} onChange={(patch, save) => setLine(editing.id, patch, save)} onSave={() => persist(linesRef.current.find((l) => l.id === editing.id))} onRemove={() => removeLine(editing.id)} onClose={() => setSheet(null)} />}
      {customSheet && <CustomSheet onAdd={addCustom} onClose={() => setCustomSheet(false)} />}
      {editCustomer && <CustomerSheet job={job} onSave={saveCustomer} onClose={() => setEditCustomer(false)} />}
      {pdf && <PdfSheet pdf={pdf} name={`${job.customer_name} - ${quote.quote_number}.pdf`} onClose={() => { URL.revokeObjectURL(pdf.url); setPdf(null) }} />}
      {discountSheet && quote && <DiscountSheet quote={quote} totals={totals} onClose={() => setDiscountSheet(false)} onDone={async () => { setDiscountSheet(false); await load() }} say={say} />}
      {sendSheet && <SendSheet job={job} totals={totals} busy={busy === 'send'} onSend={send} onClose={() => setSendSheet(false)} />}
      {toast && <div className="fixed inset-x-4 top-28 z-40 rounded-xl bg-white px-4 py-3 text-center text-sm font-semibold text-brand-black shadow-xl">{toast}</div>}
    </div>
  )
}

function Review({ job, quote, lines, totals, depositPct, status, isStaff, locked, needsApproval, approved, awaiting, toPrice, canSend, busy, onOrder, onEditLine, onEditCustomer, onPdf, onSubmit, onSend, onRespond, onApprove, onAddMore, onDiscount }) {
  const sent = Boolean(quote.sent_to_customer_at)
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Customer</p>
            <p className="text-base font-bold">{job.customer_name}</p>
            <p className="text-sm text-white/70">{job.property_address}, {job.property_postcode}</p>
            <p className="mt-1 text-xs text-white/50">{job.customer_phone || 'no phone'} · {job.customer_email || 'no email'}</p>
          </div>
          {!locked && <button onClick={onEditCustomer} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold">Edit</button>}
        </div>
      </section>

      {lines.length === 0 && <button onClick={onAddMore} className="w-full rounded-xl border border-dashed border-white/25 p-6 text-center text-sm text-white/60">No items yet. Tap to add from the price list.</button>}
      {GROUPS.map((g) => {
        const rows = lines.filter((l) => (l.group_key || 'cause') === g.key)
        if (!rows.length) return null
        return (
          <section key={g.key}>
            <p className="mb-1 px-1 text-xs font-bold uppercase tracking-wider text-brand-yellow">{g.label}</p>
            <div className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10 bg-white/5">
              {rows.map((l) => (
                <button key={l.id} onClick={() => onEditLine(l.id)} className="flex w-full items-start gap-3 p-3 text-left active:bg-white/10">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{l.description}</p>
                    <p className="text-xs text-white/50">{l.office_to_price ? 'Office to price' : lineMaths(l)}{l.location ? ` · ${l.location}` : ''}</p>
                    {l.note && <p className="mt-0.5 text-xs text-white/40">{l.note}</p>}
                  </div>
                  <p className={`text-right font-extrabold ${l.office_to_price ? 'text-status-pending' : ''}`}>{l.office_to_price ? 'TBC' : gbpInc(lineTotalPence(l) / 100, l.vat_rate)}</p>
                </button>
              ))}
            </div>
          </section>
        )
      })}

      {lines.length > 0 && (
        <section className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
          {totals.discount > 0 && <Row l="Works total ex VAT" v={gbpP(totals.gross)} />}
          {totals.discount > 0 && <Row l={`Discount${quote.discount_reason ? ` (${quote.discount_reason})` : ''}`} v={'-' + gbpP(totals.discount)} />}
          <Row l="Subtotal ex VAT" v={gbpP(totals.subtotal)} />
          <Row l="VAT" v={gbpP(totals.vat)} />
          <Row l="Total inc VAT" v={gbpP(totals.total)} bold />
          <div className="my-2 border-t border-white/10" />
          <Row l={`Deposit to book (${depositPct}%)`} v={gbpP(totals.deposit)} />
          <Row l="Balance on completion" v={gbpP(totals.balance)} />
          {quote.valid_until && <p className="mt-2 text-xs text-white/40">Valid until {new Date(quote.valid_until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
        </section>
      )}

      {quote.discount_status === 'pending' && <p className="rounded-xl border border-status-pending/40 bg-status-pending/10 p-3 text-sm text-status-pending">Discount of {gbp(quote.discount_ex_vat)} ex VAT is below the lowest price. Waiting for Lewis. The quote can be shown but not sent until he answers.</p>}
      {quote.discount_status === 'declined' && <p className="rounded-xl border border-status-declined/40 bg-status-declined/10 p-3 text-sm text-status-declined">Lewis declined the {gbp(quote.discount_ex_vat)} discount{quote.discount_note ? `: ${quote.discount_note}` : ''}. Change it before sending.</p>}
      {quote.discount_status === 'approved' && <p className="rounded-xl border border-status-approved/40 bg-status-approved/10 p-3 text-sm text-status-approved">Lewis approved the {gbp(quote.discount_ex_vat)} discount{quote.discount_note ? `: ${quote.discount_note}` : ''}.</p>}
      {toPrice.length > 0 && <p className="rounded-xl border border-status-pending/40 bg-status-pending/10 p-3 text-sm text-status-pending">{toPrice.length} line{toPrice.length === 1 ? '' : 's'} marked "Office to price". The quote can be shown but not sent until the office prices {toPrice.length === 1 ? 'it' : 'them'}.</p>}
      {!sent && needsApproval && !approved && (
        <p className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-white/70">
          {awaiting ? 'Waiting for office approval.' : 'This quote needs office approval before it can be sent to the customer.'}
          {quote.rejected_at && quote.rejection_reason && <span className="mt-1 block text-status-declined">Sent back: {quote.rejection_reason}</span>}
        </p>
      )}

      <div className="space-y-2">
        {lines.length > 0 && !locked && status !== 'accepted' && <Btn onClick={onDiscount} ghost>{totals.discount > 0 ? 'Change the discount' : 'Discount'}</Btn>}
        {lines.length > 0 && <Btn onClick={onPdf} busy={busy === 'pdf'} ghost>Show the quote (PDF)</Btn>}
        {!sent && needsApproval && !approved && !awaiting && lines.length > 0 && <Btn onClick={onSubmit} busy={busy === 'submit'}>Send to the office for approval</Btn>}
        {!sent && isStaff && (awaiting || (needsApproval && !approved)) && lines.length > 0 && <Btn onClick={onApprove} busy={busy === 'approve'} ghost>Approve this quote (office)</Btn>}
        {canSend && <Btn onClick={onSend} busy={busy === 'send'}>Email the quote to the customer</Btn>}
        {(sent || canSend) && status !== 'accepted' && <Btn onClick={onOrder}>Customer says yes: complete the order form</Btn>}
        {(sent || canSend) && status !== 'accepted' && <Btn onClick={() => onRespond('accepted')} busy={busy === 'respond'} ghost>Mark accepted without an order form</Btn>}
        {(sent || canSend) && status !== 'declined' && status !== 'accepted' && <Btn onClick={() => onRespond('declined')} busy={busy === 'respond'} ghost>Customer declined</Btn>}
        {sent && (status === 'accepted' || status === 'declined') && isStaff && <Btn onClick={() => onRespond(null)} busy={busy === 'respond'} ghost>Clear the response</Btn>}
      </div>
    </div>
  )
}

function LineSheet({ line, isStaff, locked, jobId, onChange, onSave, onRemove, onClose }) {
  const ro = locked
  const qty = Number(line.quantity) || 0
  const step = ['m', 'm2'].includes(line.unit) ? 0.5 : 1
  const minQty = line.covers_qty != null ? Number(line.covers_qty) : step
  const setQty = (q) => onChange({ quantity: Math.max(minQty, Math.round(q / step) * step) }, false)
  const done = () => { onSave(); onClose() }
  return (
    <Sheet onClose={done} title={line.description}>
      {line.specification && <p className="-mt-2 mb-3 text-sm text-white/50">{line.specification}</p>}
      <div className="space-y-4">
        <div>
          <Label>{line.unit === 'fixed' ? 'Quantity' : `How many ${unitPlural(line.unit)}`}</Label>
          <div className="flex items-center gap-2">
            <button disabled={ro} onClick={() => setQty(qty - step)} className="h-14 w-14 rounded-xl bg-white/10 text-2xl font-bold active:bg-white/20 disabled:opacity-40">−</button>
            <input type="number" inputMode="decimal" step={step} value={line.quantity ?? ''} readOnly={ro} onChange={(e) => onChange({ quantity: e.target.value }, false)} onBlur={() => onChange({ quantity: Math.max(step, Number(line.quantity) || step) })}
              className="h-14 flex-1 rounded-xl border border-white/15 bg-white/5 text-center text-2xl font-extrabold outline-none focus:border-brand-yellow" />
            <button disabled={ro} onClick={() => setQty(qty + step)} className="h-14 w-14 rounded-xl bg-white/10 text-2xl font-bold active:bg-white/20 disabled:opacity-40">+</button>
          </div>
          <p className="mt-1 text-right text-sm text-white/60">{line.office_to_price ? 'Office to price' : <>{lineMaths(line)} = <b className="text-brand-white">{gbpInc(lineTotalPence(line) / 100, line.vat_rate)}</b> inc VAT</>}</p>
        </div>
        {isStaff && (
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-brand-yellow/30 bg-brand-yellow/5 p-3">
            <label className="text-xs text-white/60">Price ex VAT (office)<input type="number" inputMode="decimal" value={line.unit_price ?? ''} onChange={(e) => onChange({ unit_price: e.target.value === '' ? null : Number(e.target.value), office_to_price: false }, false)} onBlur={onSave} className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-base text-brand-white outline-none" /></label>
            <label className="text-xs text-white/60">{line.covers_qty != null ? 'Each extra ex VAT (office)' : 'Minimum charge'}<input type="number" inputMode="decimal" value={(line.covers_qty != null ? line.extra_price : line.min_charge) ?? ''} onChange={(e) => onChange(line.covers_qty != null ? { extra_price: e.target.value === '' ? null : Number(e.target.value) } : { min_charge: e.target.value === '' ? null : Number(e.target.value) }, false)} onBlur={onSave} className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-base text-brand-white outline-none" /></label>
          </div>
        )}
        <div>
          <Label>Room or location</Label>
          <input value={line.location || ''} readOnly={ro} onChange={(e) => onChange({ location: e.target.value }, false)} onBlur={onSave} placeholder="e.g. Kitchen, rear wall"
            className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base outline-none focus:border-brand-yellow" />
          {!ro && <div className="-mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1" style={{ scrollbarWidth: 'none' }}>{ROOMS.map((r) => <Chip key={r} active={line.location === r} onClick={() => onChange({ location: r })}>{r}</Chip>)}</div>}
        </div>
        <div>
          <Label>Note for the customer</Label>
          <textarea rows={2} value={line.note || ''} readOnly={ro} onChange={(e) => onChange({ note: e.target.value }, false)} onBlur={onSave} placeholder="Optional"
            className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base outline-none focus:border-brand-yellow" />
        </div>
        <div>
          <Label>Section on the quote</Label>
          <div className="grid grid-cols-2 gap-2">
            {GROUPS.map((g) => <button key={g.key} disabled={ro} onClick={() => onChange({ group_key: g.key })} className={`rounded-xl px-3 py-3 text-sm font-bold ${line.group_key === g.key ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{g.label}</button>)}
          </div>
        </div>
        <LinePhotos lineId={line.id} jobId={jobId} readOnly={ro} />
        <div className="flex gap-2 pt-2">
          {!ro && <button onClick={onRemove} className="rounded-xl border border-status-declined/40 px-4 py-3 text-sm font-bold text-status-declined">Remove</button>}
          <button onClick={done} className="flex-1 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black">Done</button>
        </div>
      </div>
    </Sheet>
  )
}

async function shrink(file, max = 1400) {
  const bmp = await createImageBitmap(file).catch(() => null)
  if (!bmp) return file
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.8))
}

function LinePhotos({ lineId, jobId, readOnly }) {
  const [photos, setPhotos] = useState([])
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const { data } = await supabase.from('quote_line_photos').select('*').eq('line_id', lineId).order('created_at')
    const rows = data || []
    const signed = await Promise.all(rows.map((p) => supabase.storage.from(BUCKET).createSignedUrl(p.path, 3600).then((r) => r.data?.signedUrl)))
    setPhotos(rows.map((p, i) => ({ ...p, url: signed[i] })))
  }, [lineId])
  useEffect(() => { load() }, [load])
  const add = async (e) => {
    const files = [...(e.target.files || [])]; e.target.value = ''
    if (!files.length) return
    setBusy(true)
    for (const f of files) {
      const blob = await shrink(f)
      const path = `${jobId}/quote/${lineId}/${Date.now()}-${Math.random().toString(16).slice(2, 6)}.jpg`
      const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
      if (!error) await supabase.from('quote_line_photos').insert({ line_id: lineId, job_id: jobId, path })
    }
    await load(); setBusy(false)
  }
  const remove = async (p) => { await supabase.from('quote_line_photos').delete().eq('id', p.id); await supabase.storage.from(BUCKET).remove([p.path]); load() }
  return (
    <div>
      <Label>Photos</Label>
      <div className="flex flex-wrap gap-2">
        {photos.map((p) => (
          <div key={p.id} className="relative h-20 w-20 overflow-hidden rounded-lg bg-white/10">
            {p.url && <img src={p.url} alt="" className="h-full w-full object-cover" />}
            {!readOnly && <button onClick={() => remove(p)} className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 text-xs font-bold">✕</button>}
          </div>
        ))}
        {!readOnly && (
          <label className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-lg border border-dashed border-white/30 text-2xl text-white/60 active:bg-white/10">
            {busy ? <Spinner light /> : '+'}
            <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={add} disabled={busy} />
          </label>
        )}
      </div>
    </div>
  )
}

function CustomSheet({ onAdd, onClose }) {
  const [name, setName] = useState('')
  const [group, setGroup] = useState('cause')
  return (
    <Sheet onClose={onClose} title="Not on the price list">
      <p className="-mt-2 mb-3 text-sm text-white/50">Describe the work. It goes on the quote as "Office to price" and the office adds the price before it can be sent.</p>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Replace rotten skirting, hallway" className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base outline-none focus:border-brand-yellow" />
      <div className="mt-3 grid grid-cols-2 gap-2">{GROUPS.map((g) => <button key={g.key} onClick={() => setGroup(g.key)} className={`rounded-xl px-3 py-3 text-sm font-bold ${group === g.key ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{g.label}</button>)}</div>
      <button disabled={!name.trim()} onClick={() => onAdd(name.trim(), group)} className="mt-4 w-full rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-40">Add to quote</button>
    </Sheet>
  )
}

function CustomerSheet({ job, onSave, onClose }) {
  const [f, setF] = useState({ customer_name: job.customer_name || '', customer_phone: job.customer_phone || '', customer_email: job.customer_email || '', property_address: job.property_address || '', property_postcode: job.property_postcode || '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const cls = 'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base outline-none focus:border-brand-yellow'
  return (
    <Sheet onClose={onClose} title="Customer details">
      <div className="space-y-3">
        <input value={f.customer_name} onChange={set('customer_name')} placeholder="Name" className={cls} />
        <input value={f.customer_phone} onChange={set('customer_phone')} placeholder="Phone" inputMode="tel" className={cls} />
        <input value={f.customer_email} onChange={set('customer_email')} placeholder="Email" inputMode="email" className={cls} />
        <input value={f.property_address} onChange={set('property_address')} placeholder="Address" className={cls} />
        <input value={f.property_postcode} onChange={set('property_postcode')} placeholder="Postcode" className={cls} />
        <button disabled={!f.customer_name.trim() || !f.property_address.trim()} onClick={() => onSave(f)} className="w-full rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-40">Save</button>
      </div>
    </Sheet>
  )
}

function SendSheet({ job, totals, busy, onSend, onClose }) {
  const [to, setTo] = useState(job.customer_email || '')
  const ok = /\S+@\S+\.\S+/.test(to)
  return (
    <Sheet onClose={onClose} title="Email the quote">
      <p className="-mt-2 mb-3 text-sm text-white/60">The PDF goes to the customer from propertycare@hubbgroupltd.co.uk with the total of <b className="text-brand-white">{gbpP(totals.total)}</b> inc VAT.</p>
      <input value={to} onChange={(e) => setTo(e.target.value)} inputMode="email" placeholder="customer@email.com" className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base outline-none focus:border-brand-yellow" />
      <div className="mt-4 flex gap-2">
        <button onClick={onClose} className="flex-1 rounded-xl border border-white/20 py-3 text-sm font-bold">Cancel</button>
        <button disabled={!ok || busy} onClick={() => onSend(to.trim())} className="flex-1 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-40">{busy ? 'Sending…' : 'Yes, send it'}</button>
      </div>
    </Sheet>
  )
}

function PdfSheet({ pdf, name, onClose }) {
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-neutral-950">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}>
        <button onClick={onClose} className="text-sm font-semibold text-brand-yellow">← Back to quote</button>
        <a href={pdf.url} download={name} target="_blank" rel="noreferrer" className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold">Open / share</a>
      </div>
      <iframe title="Quote" src={pdf.url} className="flex-1 bg-white" />
    </div>
  )
}

const Sheet = ({ title, children, onClose }) => (
  <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/70" onClick={onClose}>
    <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl border-t border-white/15 bg-neutral-900 p-5 text-brand-white" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1.25rem)' }} onClick={(e) => e.stopPropagation()}>
      <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
      <h2 className="mb-3 text-lg font-bold">{title}</h2>
      {children}
    </div>
  </div>
)
const Chip = ({ active, onClick, children }) => <button onClick={onClick} className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${active ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{children}</button>
const Label = ({ children }) => <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-white/50">{children}</p>
const Row = ({ l, v, bold }) => <div className={`flex justify-between py-0.5 ${bold ? 'text-base font-extrabold' : 'text-white/80'}`}><span>{l}</span><span className="tabular">{v}</span></div>
const Btn = ({ onClick, busy, ghost, children }) => <button onClick={onClick} disabled={busy} className={`w-full rounded-xl py-3.5 text-sm font-bold disabled:opacity-50 ${ghost ? 'border border-white/20 text-brand-white' : 'bg-brand-yellow text-brand-black'}`}>{busy ? 'Working…' : children}</button>


// Discount, the way the paper sheet works: down to the lowest price without asking, below that Lewis decides.
function DiscountSheet({ quote, totals, onClose, onDone, say }) {
  const [head, setHead] = useState(null)
  const [inc, setInc] = useState(quote.discount_ex_vat ? String(Math.round(Number(quote.discount_ex_vat) * 120) / 100) : '')
  const [reason, setReason] = useState(quote.discount_reason || '')
  const [busy, setBusy] = useState(false)
  const call = async (body) => {
    const { data: { session } } = await supabase.auth.getSession()
    const r = await fetch('/api/pc/quote-discount', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ quoteId: quote.id, ...body }) })
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Something went wrong'); return j
  }
  useEffect(() => { call({ action: 'headroom' }).then(setHead).catch((e) => say(e.message)) }, [])
  const ex = Math.round((Number(inc) || 0) / 1.2 * 100) / 100
  const headroomInc = head ? Math.round(head.headroom * 120) / 100 : null
  const below = head && ex > head.headroom + 0.005
  const apply = async () => {
    setBusy(true)
    try { const r = await call({ action: 'apply', amount: ex, reason }); say(r.status === 'pending' ? 'Sent to Lewis to approve' : ex ? 'Discount applied' : 'Discount removed'); await onDone() } catch (e) { say(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-2xl bg-neutral-900 p-5 text-brand-white sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-extrabold">Discount</h3>
        <p className="mt-1 text-sm text-white/60">Works total {gbpP(totals.gross)} ex VAT ({gbpP(Math.round(totals.gross * 1.2))} inc).{head ? head.headroom > 0 ? ` You can take off up to ${gbpP(Math.round(head.headroom * 100))} ex VAT (${gbpP(Math.round(headroomInc * 100))} inc) without asking.` : ' Nothing on this quote can be discounted without asking Lewis.' : ' Checking the lowest prices…'}</p>
        <label className="mt-3 block text-xs font-semibold text-white/60">Money off, inc VAT (£)
          <input type="number" inputMode="decimal" step="1" value={inc} onChange={(e) => setInc(e.target.value)} className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-lg font-bold outline-none focus:border-brand-yellow" />
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {head && head.headroom > 0 && <button onClick={() => setInc(String(headroomInc))} className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold">Lowest price</button>}
          {[50, 100, 250, 500].map((n) => <button key={n} onClick={() => setInc(String(n))} className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold">£{n}</button>)}
          <button onClick={() => setInc('')} className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold">None</button>
        </div>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (the customer will see this on the quote)" className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-base outline-none focus:border-brand-yellow" />
        {Number(inc) > 0 && <p className={`mt-3 rounded-xl p-3 text-sm ${below ? 'bg-status-pending/15 text-status-pending' : 'bg-status-approved/15 text-status-approved'}`}>
          {ex ? `${gbpP(ex * 100)} ex VAT off. New total ${gbpP(Math.round((totals.gross - ex) * 1.2 * 100))} inc VAT.` : ''}{below ? ' That is under the lowest price, so Lewis has to say yes before the quote can be sent.' : ''}
        </p>}
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-xl border border-white/15 py-3 text-sm font-semibold">Cancel</button>
          <button onClick={apply} disabled={busy || !head} className="flex-1 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-50">{busy ? 'Saving…' : below ? 'Ask Lewis' : Number(inc) > 0 ? 'Apply' : 'Remove discount'}</button>
        </div>
      </div>
    </div>
  )
}
