import { useNavigate } from 'react-router-dom'
import StatusBadge from './StatusBadge'
import { PinIcon, ClockIcon, ChevronRightIcon } from './icons'

// Tappable job card for the surveyor's lists.
export default function JobCard({ job }) {
  const navigate = useNavigate()
  return (
    <button
      onClick={() => navigate(`/pc/surveyor/job/${job.id}`)}
      className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-4 text-left transition active:scale-[0.99] active:bg-white/10"
    >
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="truncate text-base font-bold text-brand-white">
            {job.customer_name}
          </p>
          <StatusBadge status={job.status} />
        </div>

        <p className="flex items-center gap-1.5 text-sm text-white/60">
          <PinIcon className="shrink-0 text-white/40" />
          <span className="truncate">
            {job.property_address}, {job.property_postcode}
          </span>
        </p>

        {job.survey_time && (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-white/60">
            <ClockIcon className="shrink-0 text-white/40" />
            {job.survey_time}
          </p>
        )}
      </div>

      <ChevronRightIcon className="shrink-0 text-white/30" />
    </button>
  )
}
