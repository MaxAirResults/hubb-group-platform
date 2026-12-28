import { useOutletContext, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import Spinner from '../../components/Spinner'

function todayStr() {
  const d = new Date(); const tz = d.getTimezoneOffset() * 60000
  return new Date(d - tz).toISOString().slice(0, 10)
}
// Is `today` within the job's works window (start .. start + days-1)?
function activeToday(job, today) {
  if (!job.works_start_date) return false
  const start = job.works_start_date
  const days = Math.max(1, job.works_days || 1)
  const end = new Date(start); end.setDate(end.getDate() + days - 1)
  return today >= start && today <= end.toISOString().slice(0, 10)
}

const STATUS = { not_started: 'Not started', in_progress: 'In progress', complete: 'Complete' }

export function WorksCard({ job, onClick }) {
  const days = job.works_days || 1
  return (
    <button onClick={onClick} className="w-full rounded-xl border border-white/10 bg-neutral-900 p-4 text-left hover:border-brand-yellow/40">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-bold text-brand-white">{job.customer_name}</p>
          <p className="truncate text-xs text-white/50">{job.property_address}</p>
        </div>
        <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[11px] font-semibold text-white/60">{STATUS[job.works_status] || 'Scheduled'}</span>
      </div>
      <p className="mt-2 text-xs text-brand-yellow">{job.works_start_date ? new Date(job.works_start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'TBC'} · {days} day{days === 1 ? '' : 's'}</p>
    </button>
  )
}

export default function EngineerToday() {
  const { jobs, loading } = useOutletContext()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const today = todayStr()
  const todays = jobs.filter((j) => activeToday(j, today) && j.works_status !== 'complete')
  const niceDate = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="mx-auto max-w-md px-5 pt-8">
      <p className="text-sm font-medium text-brand-yellow">{niceDate}</p>
      <h1 className="mb-6 text-2xl font-extrabold text-brand-white">Hi {profile?.full_name?.split(' ')[0] || 'there'} 👋</h1>
      {loading ? (
        <div className="flex justify-center pt-10"><Spinner light /></div>
      ) : todays.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-neutral-900 p-6 text-center text-sm text-white/50">No works on site today. Check My Jobs for what's coming up.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-white/60">On site today</p>
          {todays.map((j) => <WorksCard key={j.id} job={j} onClick={() => navigate(`/pc/engineer/job/${j.id}`)} />)}
        </div>
      )}
    </div>
  )
}
