import { useParams, Link } from 'react-router-dom'
import { useStore, markPaid, isLive } from '../data/store'
import { jobById, divisionById, invoiceTotals, reportFor } from '../data/queries'
import { formatGBP } from '../lib/money'

// What the customer sees when they open the payment link. No sign-in - the
// link itself is the key (a signed token in the real version). Paying here
// is what releases their report.
export default function PayPage() {
  const { number } = useParams()
  const s = useStore()
  const inv = s.invoices.find((i) => (i.number || '').toLowerCase() === (number || '').toLowerCase())
  const job = inv ? jobById(s, inv.job_id) : null
  const division = job ? divisionById(s, job.division_id) : null
  if (!inv || !job) return <div className="flex min-h-full items-center justify-center bg-neutral-100 p-8 text-neutral-500">That payment link isn't valid.</div>
  const t = invoiceTotals(inv, division.vat_rate)
  const paid = inv.status === 'paid'
  const report = reportFor(s, job.id)
  const reportOut = Boolean(report?.sent_at)

  return (
    <div className="flex min-h-full flex-col items-center bg-neutral-100 px-5 py-10 text-black">
      <div className="w-full max-w-md">
        <p className="mb-6 text-center text-2xl font-extrabold tracking-tight"><span style={{ color: '#f5c518' }}>HUBB</span> Group <span className="block text-[11px] font-semibold uppercase tracking-[0.25em]" style={{ color: division.accent }}>{division.name}</span></p>
        <div className="rounded-2xl bg-white p-6 shadow-xl">
          {paid ? (
            <>
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-xl text-emerald-600">✓</div>
              <h1 className="text-center text-xl font-extrabold">Thank you - paid</h1>
              <p className="mt-2 text-center text-sm text-neutral-600">{reportOut ? <>Your Leak Detection Report has been emailed to <b>{job.customer_email}</b>.</> : <>Your Leak Detection Report will be emailed to <b>{job.customer_email}</b> once the job is complete and all invoices are settled.</>}</p>
              <p className="mt-4 text-center text-xs text-neutral-400">Invoice {inv.number} · {formatGBP(t.total)}</p>
            </>
          ) : (
            <>
              <h1 className="text-xl font-extrabold">Invoice {inv.number}</h1>
              <p className="text-sm text-neutral-600">{job.customer_name} · {job.address}, {job.postcode}</p>
              <table className="my-5 w-full text-sm">
                <tbody>
                  {inv.lines.map((l, i) => <tr key={i} className="border-b border-neutral-100"><td className="py-2">{l.description}</td><td className="py-2 text-right tabular">{formatGBP(l.qty * l.unit_price)}</td></tr>)}
                  <tr><td className="pt-3 text-neutral-500">VAT at {division.vat_rate}%</td><td className="pt-3 text-right tabular">{formatGBP(t.vat)}</td></tr>
                  <tr><td className="pt-2 text-base font-bold">Total</td><td className="pt-2 text-right text-xl font-extrabold tabular">{formatGBP(t.total)}</td></tr>
                </tbody>
              </table>
              {isLive ? (
                <div className="rounded-xl bg-neutral-100 p-4 text-sm text-neutral-700">
                  {inv.ghl_invoice_id
                    ? <><p className="font-semibold">Your invoice has been emailed and texted to you with a Pay now link.</p><p className="mt-1">Use that link to pay by card, pay by bank transfer using the details below quoting {inv.number}, or pay the engineer on the card machine.</p></>
                    : <><p className="font-semibold">Please pay by bank transfer using the details below, quoting {inv.number}.</p><p className="mt-1">Or pay the engineer on the card machine.</p></>}
                </div>
              ) : (
                <button onClick={() => markPaid(inv.id, null)} className="h-12 w-full rounded-xl text-base font-bold text-black hover:brightness-95" style={{ backgroundColor: '#f5c518' }}>
                  Pay {formatGBP(t.total)} by card
                </button>
              )}
              {inv.notes && <p className="mb-3 whitespace-pre-line text-xs text-neutral-500">{inv.notes}</p>}
              <p className="mt-3 text-center text-xs text-neutral-500">Your Leak Detection Report is emailed to you once the job is complete and payment is received.</p>
              <p className="mt-4 border-t border-neutral-100 pt-3 text-[11px] leading-relaxed text-neutral-400">Prefer bank transfer? {division.settings.company?.bank || 'Details on the invoice'} · reference {inv.number}.</p>
            </>
          )}
        </div>
        <p className="mt-6 text-center text-[11px] text-neutral-400">{division.legal_entity} · {division.settings.company?.phone}</p>

      </div>
    </div>
  )
}
