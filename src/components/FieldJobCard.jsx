import { Link } from 'react-router-dom'
import { useStore } from '../data/store'
import { divisionById, isContinuing, visitsFor, personById } from '../data/queries'
import { useAuth } from '../context/AuthContext'
import { useDivision } from '../context/DivisionContext'
import StatusBadge from './StatusBadge'
import Priority from './Priority'
import { Card } from './ui'

// What an engineer needs at a glance, standing at the van door.
export default function FieldJobCard({ job }) {
  const s = useStore()
  const { profile } = useAuth()
  const division = divisionById(s, job.division_id)
  const { division: current } = useDivision()
  const away = current && division && current.id !== division.id
  const helping = job.helper_id && job.helper_id === profile?.id
  const mate = personById(s, helping ? job.assigned_to : job.helper_id)
  return (
    <Card as={Link} to={`/field/job/${job.id}`}
      className={`block p-4 transition active:bg-white/10 ${job.priority === 'emergency' ? 'border-red-500/40' : ''}`}>
      <div className="mb-1.5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-bold text-white">{job.customer_name}</p>
          <p className="text-xs text-white/40">{away && <span className="mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide" style={{ color: division.accent, backgroundColor: `${division.accent}22` }}>{division.name}</span>}{job.job_number}{isContinuing(s, job) ? ` · day ${visitsFor(s, job.id).length + 1}` : ''}{mate ? (helping ? ` · second engineer with ${mate.full_name.split(' ')[0]}` : ` · with ${mate.full_name.split(' ')[0]}`) : ''}</p>
        </div>
        <StatusBadge slug={division?.slug} status={job.status} />
      </div>
      <p className="text-sm text-white/70">{job.address}</p>
      <p className="accent text-sm font-semibold">{job.postcode}</p>
      <div className="mt-3 flex items-center gap-2 text-xs">
        {job.scheduled_time && (
          <span className="rounded-md bg-white/10 px-2 py-1 font-bold tabular text-white/80">{job.scheduled_time}</span>
        )}
        <Priority value={job.priority} className="px-2 py-1" />
      </div>
    </Card>
  )
}
