import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import Spinner from '../../../components/Spinner'
import SignaturePad from '../../../components/SignaturePad'
import { SurveyPhotos } from '../../../components/SurveyPhotos'
import { totalsPence, toPence, gbpP, gbp } from '../../../lib/pricelist'

const BUCKET = 'survey-files'
const STAFF = ['admin', 'owner', 'manager']
const GUAR = [['10yr', '10 year'], ['20yr', '20 year'], ['ibg', 'Insurance backed']]
const DEP = [['card', 'Card'], ['bank', 'Bank transfer'], ['cheque', 'Cheque'], ['cash', 'Cash']]
const CUST = [['homeowner', 'Homeowner'], ['landlord', 'Landlord'], ['other', 'Other']]
const inp = 'w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-base text-brand-white outline-none focus:border-brand-yellow'

// The Order Form for an accepted quote. The paper copy is what the customer signs
// on the doorstep; this records the same details (order number, guarantee,
// deposit, start-early consent), takes a photo of the signed paper, optionally
// captures signatures, produces the PDF with the terms page, marks the quote
// accepted and puts the job on the works board.
export default function OrderForm() {
  const { id, quoteId } = useParams()
  const navigate = useNavigate()
  const { user, role, profile } = useAuth()
  const isStaff = STAFF.includes(role)
  const [job, setJob] = useState(null)
  const [quote, setQuote] = useState(null)
  const [lines, setLines] = useState([])
  const [o, setO] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState('')
  const say = (m) => { setToast(m); setTimeout(() => setToast(''), 3500) }

  useEffect(() => {
    (async () => {
      const [{ data: j }, { data: q }, { data: ls }, { data: ex }] = await Promise.all([
        supabase.from('survey_jobs').select('*').eq('id', id).single(),
        supabase.from('quotes').select('*').eq('id', quoteId).single(),
        supabase.from('quote_lines').select('*').eq('quote_id', quoteId).order('sort_order'),
        supabase.from('quote_orders').select('*').eq('quote_id', quoteId).maybeSingle(),
      ])
      setJob(j); setQuote(q); setLines(ls || [])
      const t = totalsPence(ls || [], q?.deposit_pct ?? 20, Math.round((Number(q?.discount_ex_vat) || 0) * 100))
      setO(ex || { quote_id: quoteId, job_id: id, order_number: '', customer_type: j?.customer_type || null, works_address: '', est_start: '', est_days: '', guarantee: [], deposit_method: null, deposit_paid: '', discount: 0, discount_reason: '', start_early: false, notes: '', customer_signature: '', customer_print_name: j?.customer_name || '', surveyor_signature: '', surveyor_print_name: profile?.full_name || '' })
      setLoading(false)
    })()
  }, [id, quoteId, profile?.full_name])

  if (loading || !o) return <div className="flex min-h-full items-center justify-center bg-neutral-950"><Spinner light /></div>
  if (!job || !quote) return <div className="p-6 text-brand-white">Not found.</div>

  const base = totalsPence(lines, quote.deposit_pct ?? 20, Math.round((Number(quote.discount_ex_vat) || 0) * 100))
  const discount = toPence(o.discount)
  const sub = base.subtotal - discount
  const vat = discount ? Math.round(base.vat * (sub / (base.subtotal || 1))) : base.vat
  const totals = { subtotal: base.subtotal, discount, vat, total: sub + vat }
  const set = (k) => (e) => setO({ ...o, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e })
  const togg = (k, v) => setO({ ...o, [k]: (o[k] || []).includes(v) ? o[k].filter((x) => x !== v) : [...(o[k] || []), v] })

  async function save(extra = {}) {
    let number = o.order_number?.trim()
    if (!number) { const { data } = await supabase.rpc('next_order_number'); number = data }
    const row = {
      quote_id: quoteId, job_id: id, order_number: number, customer_type: o.customer_type, works_address: o.works_address || null,
      est_start: o.est_start || null, est_days: o.est_days === '' ? null : Number(o.est_days), guarantee: o.guarantee || [],
      deposit_method: o.deposit_method, deposit_paid: o.deposit_paid === '' ? null : Number(o.deposit_paid),
      discount: Number(o.discount) || 0, discount_reason: o.discount_reason || null,
      start_early: Boolean(o.start_early), start_early_signed_at: o.start_early ? (o.start_early_signed_at || new Date().toISOString()) : null,
      customer_signature: o.customer_signature || null, customer_print_name: o.customer_print_name || null,
      surveyor_signature: o.surveyor_signature || null, surveyor_print_name: o.surveyor_print_name || null,
      notes: o.notes || null, ...extra,
    }
    const { data, error } = await supabase.from('quote_orders').upsert(row, { onConflict: 'quote_id' }).select().single()
    if (error) throw new Error(error.message.replace(/^.*?:\s*(?=[A-Z])/, ''))
    setO({ ...o, ...data }); return data
  }
  async function complete() {
    setBusy('complete')
    try {
      if (Number(o.deposit_paid) > 0 && !o.deposit_method) throw new Error('Say how the deposit was paid (card, bank transfer, cheque or cash)')
      const { count } = await supabase.from('survey_photos').select('id', { count: 'exact', head: true }).eq('job_id', id).eq('room_name', 'Paperwork')
      if (!(count > 0) && !o.customer_signature) throw new Error('Photograph the signed paper order form, or capture the customer\'s signature here, before completing')
      const saved = await save({ signed_at: o.signed_at || new Date().toISOString() })
      if (o.customer_type && o.customer_type !== job.customer_type) await supabase.from('survey_jobs').update({ customer_type: o.customer_type }).eq('id', id)
      // the PDF, with the terms page
      const doc = (await import('../../../lib/pdf/orderFormPdf')).generateOrderFormPdf({ job, quote, lines, order: saved, surveyorName: profile?.full_name, totals })
      const path = `${id}/documents/order-${saved.order_number}.pdf`
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, doc.output('blob'), { upsert: true, contentType: 'application/pdf' })
      if (upErr) throw upErr
      await supabase.from('quote_orders').update({ pdf_path: path }).eq('quote_id', quoteId)
      // accepted: works board + GHL card, then the customer's copy by email
      const { data: { session } } = await supabase.auth.getSession()
      const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }
      const r = await fetch('/api/pc/send-quote', { method: 'POST', headers: H, body: JSON.stringify({ quoteId, action: 'respond', response: 'accepted' }) })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not mark accepted')
      let emailNote = job.customer_email ? '' : ' No email on the job, so no copy was sent.'
      if (job.customer_email) { const e = await fetch('/api/pc/send-quote', { method: 'POST', headers: H, body: JSON.stringify({ action: 'email-doc', jobId: id, doc: 'order' }) }); if (!e.ok) emailNote = ' The email copy did not send; send it from the office.' }
      await supabase.from('audit_log').insert({ job_id: id, user_id: user?.id, action: 'order_completed', detail: `Order ${saved.order_number} completed for ${quote.quote_number} (${gbpP(totals.total)} inc VAT, deposit ${saved.deposit_paid ? gbp(saved.deposit_paid) + ' by ' + (saved.deposit_method || '?') : 'none taken'})` })
      say(`Order complete. The job is on the works board.${emailNote}`)
      setTimeout(() => navigate(isStaff ? `/office/surveys/job/${id}` : `/pc/surveyor/job/${id}`), 1200)
    } catch (e) { say(e.message) } finally { setBusy('') }
  }
  async function preview() {
    setBusy('pdf')
    try { const saved = await save(); const doc = (await import('../../../lib/pdf/orderFormPdf')).generateOrderFormPdf({ job, quote, lines, order: saved, surveyorName: profile?.full_name, totals }); window.open(URL.createObjectURL(doc.output('blob')), '_blank') } catch (e) { say(e.message) } finally { setBusy('') }
  }

  return (
    <div className="min-h-full bg-neutral-950 pb-32 text-brand-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-neutral-950/95 px-4 pb-3 backdrop-blur" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}>
        <button onClick={() => navigate(-1)} className="py-1 text-sm font-semibold text-brand-yellow">← Back</button>
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-yellow">Order form · {quote.quote_number}</p>
        <h1 className="text-lg font-extrabold leading-tight">{job.customer_name}</h1>
        <p className="text-xs text-white/50">{job.property_address}, {job.property_postcode}</p>
      </header>
      <main className="mx-auto max-w-md space-y-4 px-4 pt-4">
        <Card title="Works ordered">
          <div className="divide-y divide-white/5 rounded-xl border border-white/10 bg-white/5">
            {lines.map((l) => <div key={l.id} className="flex justify-between gap-3 px-3 py-2 text-sm"><span>{l.description}{l.location ? <span className="text-white/50"> · {l.location}</span> : null}</span><span className="font-bold tabular">{gbp(l.line_total)}</span></div>)}
          </div>
          <div className="space-y-1 text-sm">
            <Row l="Price ex VAT" v={gbpP(totals.subtotal)} />
            {isStaff && <div className="grid grid-cols-2 gap-2 py-1"><label className="text-xs text-white/50">Discount (£, office only)<input type="number" inputMode="decimal" value={o.discount} onChange={set('discount')} className={`${inp} mt-1`} /></label><label className="text-xs text-white/50">Reason<input value={o.discount_reason || ''} onChange={set('discount_reason')} className={`${inp} mt-1`} /></label></div>}
            {discount > 0 && <Row l="Discount" v={'-' + gbpP(discount)} />}
            <Row l="VAT at 20%" v={gbpP(totals.vat)} />
            <Row l="Total to pay" v={gbpP(totals.total)} bold />
            <Row l="Balance on completion" v={gbp(totals.total / 100 - (Number(o.deposit_paid) || 0))} />
          </div>
        </Card>
        <Card title="Order details">
          <label className="block text-xs text-white/50">Order form number<span className="block text-[11px] text-white/35">Type the number from the paper pad, or leave blank for the next app number</span><input value={o.order_number || ''} onChange={set('order_number')} placeholder="e.g. 0042" className={`${inp} mt-1`} /></label>
          <Chips label="Customer is" options={CUST} value={o.customer_type} onChange={(v) => setO({ ...o, customer_type: v })} />
          <label className="block text-xs text-white/50">Address of the works, if different<input value={o.works_address || ''} onChange={set('works_address')} className={`${inp} mt-1`} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-white/50">Estimated start<input type="date" value={o.est_start || ''} onChange={set('est_start')} className={`${inp} mt-1`} /></label>
            <label className="block text-xs text-white/50">Estimated days<input type="number" inputMode="numeric" value={o.est_days ?? ''} onChange={set('est_days')} className={`${inp} mt-1`} /></label>
          </div>
          <Chips label="Guarantee" options={GUAR} multi value={o.guarantee || []} onToggle={(v) => togg('guarantee', v)} />
          <Chips label="Deposit paid by" options={DEP} value={o.deposit_method} onChange={(v) => setO({ ...o, deposit_method: v })} />
          <label className="block text-xs text-white/50">Deposit taken today (£ inc VAT). Leave blank if the office will send a payment link.<input type="number" inputMode="decimal" value={o.deposit_paid ?? ''} onChange={set('deposit_paid')} className={`${inp} mt-1`} /></label>
          <label className="block text-xs text-white/50">Notes<textarea rows={2} value={o.notes || ''} onChange={set('notes')} className={`${inp} mt-1`} /></label>
        </Card>
        <Card title="Right to cancel">
          <p className="text-xs leading-relaxed text-white/60">The customer can cancel within 14 days of signing. Any deposit is refunded in full if work has not started.</p>
          <label className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3 text-sm"><input type="checkbox" checked={Boolean(o.start_early)} onChange={set('start_early')} className="mt-1 h-5 w-5 accent-brand-yellow" /><span>Customer asks us to <b>start within the 14 days</b> and understands they pay for work done if they then cancel.</span></label>
        </Card>
        <Card title="Signed paperwork" hint="Photograph the signed paper order form, front and back.">
          <SurveyPhotos jobId={id} room="Paperwork" label="Paper copies" />
        </Card>
        <Card title="Signatures in the app" hint="Optional when the paper copy is signed.">
          <label className="block text-xs text-white/50">Customer name<input value={o.customer_print_name || ''} onChange={set('customer_print_name')} className={`${inp} mt-1 mb-2`} /></label>
          <SignaturePad value={o.customer_signature || ''} onChange={(v) => setO({ ...o, customer_signature: v })} />
          <label className="mt-3 block text-xs text-white/50">Signed for HUBB Group<input value={o.surveyor_print_name || ''} onChange={set('surveyor_print_name')} className={`${inp} mt-1 mb-2`} /></label>
          <SignaturePad value={o.surveyor_signature || ''} onChange={(v) => setO({ ...o, surveyor_signature: v })} />
        </Card>
      </main>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-brand-black px-4 pt-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <div className="mx-auto grid max-w-md grid-cols-2 gap-2">
          <button onClick={preview} disabled={!!busy} className="rounded-xl border border-white/20 py-3 text-sm font-bold disabled:opacity-50">{busy === 'pdf' ? 'Working…' : 'Preview order PDF'}</button>
          <button onClick={complete} disabled={!!busy} className="rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-50">{busy === 'complete' ? 'Completing…' : o.signed_at ? 'Save and re-send' : 'Complete order'}</button>
        </div>
        <p className="mx-auto mt-1 max-w-md text-center text-[11px] text-white/40">Complete marks the quote accepted, emails the customer their order and terms, and puts the job on the works board.</p>
      </div>
      {toast && <div className="fixed inset-x-4 top-24 z-40 rounded-xl bg-white px-4 py-3 text-center text-sm font-semibold text-brand-black shadow-xl">{toast}</div>}
    </div>
  )
}
const Card = ({ title, hint, children }) => <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4"><h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-yellow">{title}</h2>{hint && <p className="mt-0.5 text-xs text-white/45">{hint}</p>}<div className="mt-3 space-y-3">{children}</div></section>
const Row = ({ l, v, bold }) => <div className={`flex justify-between ${bold ? 'text-base font-extrabold' : 'text-white/80'}`}><span>{l}</span><span className="tabular">{v}</span></div>
const Chips = ({ label, options, value, onChange, multi, onToggle }) => <div>{label && <p className="mb-1.5 text-xs font-semibold text-white/50">{label}</p>}<div className="flex flex-wrap gap-2">{options.map(([k, l]) => { const on = multi ? (value || []).includes(k) : value === k; return <button key={k} onClick={() => (multi ? onToggle(k) : onChange(on ? null : k))} className={`rounded-full px-3.5 py-2 text-sm font-semibold ${on ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{l}</button> })}</div></div>
