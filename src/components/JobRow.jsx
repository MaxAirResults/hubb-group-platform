import { Link } from 'react-router-dom'
import { useStore } from '../data/store'
import { divisionById, personById, isContinuing, visitsFor } from '../data/queries'
import { fmtDay } from '../lib/dates'
import StatusBadge from './StatusBadge'
import Priority from './Priority'

// One job in an office list. `showDivision` is on in the group view so you can
// tell at a glance which team a row belongs to.
// `compact` drops the date and engineer columns for narrow cards.
export default function JobRow({ job, showDivision = false, trailing, compact = false }) {
  const s = useStore()
  const division = divisionById(s, job.division_id)
  const who = personById(s, job.assigned_to)

  return (
    <div className="flex items-center gap-3 border-b border-white/5 px-4 py-3 last:border-0 hover:bg-white/[0.04]">
      {showDivision && (
        <span className="h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: division?.accent }} title={division?.name} />
      )}
      <Link to={`/office/job/${job.id}`} className="flex min-w-0 flex-1 items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate text-sm font-bold text-white">
            {job.customer_name} <Priority value={job.priority} />
          </p>
          <p className="truncate text-xs text-white/45">
            {job.job_number} · {job.address}, {job.postcode}{isContinuing(s, job) ? ` · day ${visitsFor(s, job.id).length + 1}` : ''}
          </p>
        </div>
        {!compact && <div className="hidden w-32 shrink-0 text-xs text-white/55 sm:block">
          {job.scheduled_date ? (
            <>{fmtDay(job.scheduled_date)}{job.scheduled_time ? ` · ${job.scheduled_time}` : ''}</>
          ) : (
            <span className="text-white/30">Not booked</span>
          )}
        </div>}
        {!compact && <div className="hidden w-28 shrink-0 truncate text-xs text-white/55 md:block">
          {who?.full_name ?? <span className="text-white/30">Unassigned</span>}
        </div>}
        <StatusBadge slug={division?.slug} status={job.status} />
      </Link>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  )
}
