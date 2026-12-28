import { useParams, Link } from 'react-router-dom'
import { useStore } from '../../data/store'
import { jobById, divisionById, invoiceFor, invoiceTotals, visitsFor } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { fmtDate } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import DocShell, { KV } from './DocShell'

// The invoice as the customer receives it (the real one is raised in Xero;
// this is the same content, so what they see and what's in Xero match).
export default function InvoiceDoc() {
  const { id, invoiceId } = useParams()
  const s = useStore()
  const { isField } = useDivision()
  const job = jobById(s, id)
  const inv = (invoiceId && s.invoices.find((i) => i.id === invoiceId)) || invoiceFor(s, id)
  const visits = visitsFor(s, id)
  const visit = inv ? visits.find((v) => v.id === inv.visit_id) : null
  const dates = visit ? [visit.date] : visits.length ? visits.map((v) => v.date) : [job?.scheduled_date]
  if (!job) return <div className="p-8 text-white">Job not found.</div>
  const division = divisionById(s, job.division_id)
  const back = isField ? `/field/job/${id}` : `/office/job/${id}`
  if (!inv || inv.status === 'draft') return <div className="flex min-h-full items-center justify-center bg-neutral-950 p-8 text-white/60"><div>No invoice raised yet. <Link to={back} className="accent">Back</Link></div></div>
  const t = invoiceTotals(inv, division.vat_rate)
  const co = division.settings.company || {}
  const badge = inv.status === 'paid'
    ? <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">Paid</span>
    : <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-300">Unpaid</span>

  return (
    <DocShell title={`Invoice ${inv.number}`} backTo={back} division={division} badge={badge}>
      <div className="mb-8 flex items-start justify-between gap-6">
        <div>
          <h1 className="text-2xl font-extrabold">Invoice</h1>
          <p className="text-sm text-black/60">{inv.number}</p>
        </div>
        <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-right">
          <KV label="Date">{fmtDate(inv.raised_at?.slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' })}</KV>
          <KV label="Job">{job.job_number}</KV>
          {inv.status === 'paid' && <KV label="Paid">{fmtDate(inv.paid_at?.slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' })}</KV>}
        </div>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-6">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-black/45">Bill to</p>
          <p className="text-sm font-semibold">{job.customer_name}</p>
          <p className="text-sm text-black/70">{job.address}</p>
          <p className="text-sm text-black/70">{job.postcode}</p>
          <p className="mt-1 text-xs text-black/50">{job.customer_email}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-black/45">Work carried out</p>
          <p className="text-sm text-black/80">{division.settings.report_label} at {job.postcode}, {dates.map((d) => fmtDate(d, { day: 'numeric', month: 'long', year: 'numeric' })).join(', ')}{visit && (visits.length > 1 || visit.continues) ? ` (day ${visit.day_no})` : ''}</p>
          {inv.notes && <p className="mt-1 whitespace-pre-line text-xs text-black/60">{inv.notes}</p>}
        </div>
      </div>

      <table className="mb-6 w-full text-sm">
        <thead><tr className="border-b-2 border-black/80 text-[10px] font-bold uppercase tracking-wider text-black/60">
          <th className="py-2 text-left">Description</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Unit</th><th className="py-2 text-right">Amount</th>
        </tr></thead>
        <tbody>
          {inv.lines.map((l, i) => (
            <tr key={i} className="border-b border-black/10">
              <td className="py-2.5">{l.description}</td>
              <td className="py-2.5 text-right tabular">{l.qty} {l.unit}</td>
              <td className="py-2.5 text-right tabular">{formatGBP(l.unit_price)}</td>
              <td className="py-2.5 text-right font-semibold tabular">{formatGBP(l.qty * l.unit_price)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan="3" className="pt-3 text-right text-black/60">Subtotal</td><td className="pt-3 text-right tabular">{formatGBP(t.subtotal)}</td></tr>
          <tr><td colSpan="3" className="py-1 text-right text-black/60">VAT at {division.vat_rate}%</td><td className="py-1 text-right tabular">{formatGBP(t.vat)}</td></tr>
          <tr><td colSpan="3" className="pt-2 text-right text-base font-bold">Total due</td><td className="pt-2 text-right text-xl font-extrabold tabular" style={{ color: division.accent === '#f5c518' ? '#000' : division.accent }}>{formatGBP(t.total)}</td></tr>
        </tfoot>
      </table>

      <div className="grid gap-4 rounded-xl bg-neutral-100 p-4 text-sm sm:grid-cols-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-black/45">Pay online</p>
          <p className="text-black/80">Card payment link: <Link to={`/pay/${inv.number}`} className="font-mono text-xs underline">https://pay.hubb/{inv.number?.toLowerCase()}</Link></p>
          <p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-black/45">Bank transfer</p>
          <p className="text-black/80">{co.bank || '-'} · Reference {inv.number}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-black/45">Terms</p>
          <p className="text-black/80">{co.payment_terms || 'Payment due on receipt.'}</p>
        </div>
      </div>
    </DocShell>
  )
}
