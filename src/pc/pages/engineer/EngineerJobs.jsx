import { useOutletContext, useNavigate } from 'react-router-dom'
import Spinner from '../../components/Spinner'
import { WorksCard } from './EngineerToday'

export default function EngineerJobs() {
  const { jobs, loading } = useOutletContext()
  const navigate = useNavigate()
  const open = jobs.filter((j) => j.works_status !== 'complete')
  const done = jobs.filter((j) => j.works_status === 'complete')

  return (
    <div className="mx-auto max-w-md px-5 pt-8">
      <h1 className="mb-5 text-2xl font-extrabold text-brand-white">My Jobs</h1>
      {loading ? (
        <div className="flex justify-center pt-10"><Spinner light /></div>
      ) : jobs.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-neutral-900 p-6 text-center text-sm text-white/50">No works jobs assigned to you yet.</p>
      ) : (
        <div className="space-y-5">
          <div className="space-y-3">
            <p className="text-sm font-semibold text-white/60">Upcoming / in progress</p>
            {open.length ? open.map((j) => <WorksCard key={j.id} job={j} onClick={() => navigate(`/pc/engineer/job/${j.id}`)} />) : <p className="text-sm text-white/40">Nothing open.</p>}
          </div>
          {done.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-white/40">Completed</p>
              {done.map((j) => <WorksCard key={j.id} job={j} onClick={() => navigate(`/pc/engineer/job/${j.id}`)} />)}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
