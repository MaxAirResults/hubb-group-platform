import { useParams } from 'react-router-dom'
import { useStore } from '../../data/store'
import { payRows, personById, divisionById } from '../../data/queries'
import { monthEnd, fmtMonth, fmtDay, fmtLong, payRunDate } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import DocShell from './DocShell'
import { openPdf, payStatementPdfUrl } from '../../lib/api'

// One engineer's pay statement for a month: the jobs the customer paid for,
// and their share of each. What replaces the old timesheet.
export default function PayStatementDoc() {
  const { divisionId, profileId, month } = useParams()
  const s = useStore()
  const division = divisionById(s, divisionId)
  const person = personById(s, profileId)
  const row = payRows(s, divisionId, month, monthEnd(month)).find((r) => r.profile_id === profileId)
  if (!division || !person) return <div className="p-8 text-white">Not found.</div>
  const rules = division.settings.pay

  return (
    <DocShell title={`Pay statement · ${person.full_name} · ${fmtMonth(month)}`} backTo="/office/pay" division={division} pdf={() => openPdf(payStatementPdfUrl(divisionId, profileId, month))}>
      <h1 className="text-2xl font-extrabold">Pay statement</h1>
      <p className="mb-6 text-sm text-black/60">{person.full_name} · {fmtMonth(month)} · paid {fmtLong(payRunDate(month))}</p>
      {row ? (
        <>
          <table className="mb-6 w-full text-sm">
            <thead><tr className="border-b-2 border-black/80 text-[10px] font-bold uppercase tracking-wider text-black/60">
              <th className="py-2 text-left">Customer paid</th><th className="py-2 text-left">Job</th><th className="py-2 text-right">Hours</th><th className="py-2 text-right">Labour {rules.labour_share_pct}%</th><th className="py-2 text-right">Gas {rules.gas_share_pct}%</th><th className="py-2 text-right">Materials</th><th className="py-2 text-right">Total</th>
            </tr></thead>
            <tbody>
              {row.items.sort((a, b) => a.earned.localeCompare(b.earned)).map((p) => {
                const j = s.jobs.find((x) => x.id === p.job_id)
                return (
                  <tr key={p.id} className="border-b border-black/10">
                    <td className="py-2">{fmtDay(p.earned)}</td><td className="py-2">{j ? `${j.job_number} · ${j.customer_name}` : `${p.note || 'Day'} (not a job)`}</td>
                    <td className="py-2 text-right tabular">{p.hours}</td><td className="py-2 text-right tabular">{formatGBP(p.labour)}</td>
                    <td className="py-2 text-right tabular">{p.gas ? formatGBP(p.gas) : '-'}</td><td className="py-2 text-right tabular">{p.materials ? formatGBP(p.materials) : '-'}</td>
                    <td className="py-2 text-right font-semibold tabular">{formatGBP(p.total)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot><tr><td colSpan="2" className="pt-3 text-base font-bold">Total</td><td className="pt-3 text-right tabular">{row.hours}</td><td className="pt-3 text-right tabular">{formatGBP(row.labour)}</td><td className="pt-3 text-right tabular">{formatGBP(row.gas)}</td><td className="pt-3 text-right tabular">{formatGBP(row.materials)}</td><td className="pt-3 text-right text-xl font-extrabold tabular">{formatGBP(row.total)}</td></tr></tfoot>
          </table>
          <p className="text-xs text-black/50">Pay is your share of each invoice the customer has paid: {rules.labour_share_pct}% of on-site hours, {rules.gas_share_pct}% of tracer gas, materials reimbursed at cost{rules.materials_cap != null ? ` up to ${formatGBP(rules.materials_cap)}` : ''}. Jobs the customer hasn't paid for yet are not included and roll into a later month.</p>
        </>
      ) : <p className="text-sm text-black/60">Nothing paid by customers in {fmtMonth(month)}.</p>}
    </DocShell>
  )
}
