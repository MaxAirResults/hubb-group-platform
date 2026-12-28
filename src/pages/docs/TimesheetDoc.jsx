import { useParams } from 'react-router-dom'
import { useStore } from '../../data/store'
import { timesheetRows, timesheetFor, personById, divisionById } from '../../data/queries'
import { fmtMonth, fmtDay } from '../../lib/dates'
import DocShell from './DocShell'
import { openPdf, timesheetPdfUrl } from '../../lib/api'

const h = (n) => (Number(n) ? String(Math.round(Number(n) * 100) / 100) : '-')

// One person's timesheet for a month, as the engineer gets it.
export default function TimesheetDoc() {
  const { divisionId, profileId, month } = useParams()
  const s = useStore()
  const division = divisionById(s, divisionId)
  const person = personById(s, profileId)
  if (!division || !person) return <div className="p-8 text-white">Not found.</div>
  const { rows, totals } = timesheetRows(s, divisionId, profileId, month)
  const sheet = timesheetFor(s, divisionId, profileId, month)
  const status = { published: 'to check', sent: 'sent to check', confirmed: 'confirmed', queried: 'queried' }[sheet?.status] || 'not published'
  return (
    <DocShell title={`Timesheet · ${person.full_name} · ${fmtMonth(month)}`} backTo="/office/timesheets" division={division} pdf={() => openPdf(timesheetPdfUrl(divisionId, profileId, month))}>
      <h1 className="text-2xl font-extrabold">Timesheet</h1>
      <p className="mb-6 text-sm text-black/60">{person.full_name} · {fmtMonth(month)} · {status}</p>
      <table className="mb-6 w-full text-sm">
        <thead><tr className="border-b-2 border-black/80 text-[10px] font-bold uppercase tracking-wider text-black/60">
          <th className="py-2 text-left">Date</th><th className="py-2 text-left">Job</th><th className="py-2 text-center">Start</th><th className="py-2 text-center">Finish</th><th className="py-2 text-right">Rate 1</th><th className="py-2 text-right">Rate 2</th><th className="py-2 text-right">Hours</th><th className="py-2 pl-3 text-left">Note</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-black/10">
              <td className="py-2">{fmtDay(r.date)}</td>
              <td className="py-2">{r.kind === 'job' ? `${r.job?.job_number || ''}${r.visit?.day_no && s.visits.filter((v) => v.job_id === r.job?.id).length > 1 ? ` day ${r.visit.day_no}` : ''} · ${r.job?.customer_name || ''}${r.job?.postcode ? `, ${r.job.postcode}` : ''}${r.role === 'second' ? ' (second engineer)' : ''}` : `${r.note} (not a job)`}</td>
              <td className="py-2 text-center tabular">{r.start || '-'}</td><td className="py-2 text-center tabular">{r.end || '-'}</td>
              <td className="py-2 text-right tabular">{h(r.r1)}</td><td className="py-2 text-right tabular">{h(r.r2)}</td><td className="py-2 text-right font-semibold tabular">{h(r.hours)}</td>
              <td className="py-2 pl-3 text-black/60">{r.kind === 'job' ? r.note : ''}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td className="pt-3 text-base font-bold" colSpan="2">{totals.days} {totals.days === 1 ? 'day' : 'days'}</td><td colSpan="2" /><td className="pt-3 text-right tabular">{h(totals.r1)}</td><td className="pt-3 text-right tabular">{h(totals.r2)}</td><td className="pt-3 text-right text-xl font-extrabold tabular">{h(totals.hours)}</td><td /></tr></tfoot>
      </table>
      {!rows.length && <p className="mb-4 text-sm text-black/60">Nothing recorded in {fmtMonth(month)}.</p>}
      <p className="text-xs text-black/50">Rate 1 is standard hours, rate 2 out of hours, as recorded on the job sheets. Pay is worked out from these hours once each customer has paid - see the pay statement.</p>
      {sheet?.engineer_note && <p className="mt-3 text-xs text-black/70">{person.full_name.split(' ')[0]} said: "{sheet.engineer_note}"</p>}
    </DocShell>
  )
}
