import { useOutletContext } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import JobCard from '../../components/JobCard'
import Spinner from '../../components/Spinner'

// Local YYYY-MM-DD (matches the date stored in survey_jobs.survey_date).
function todayStr() {
  const d = new Date()
  const tz = d.getTimezoneOffset() * 60000
  return new Date(d - tz).toISOString().slice(0, 10)
}

export default function Today() {
  const { jobs, loading, error } = useOutletContext()
  const { profile } = useAuth()
  const today = todayStr()
  const todaysJobs = jobs.filter((j) => j.survey_date === today)

  const niceDate = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <div className="mx-auto max-w-md px-5 pt-8">
      <p className="text-sm font-medium text-brand-yellow">{niceDate}</p>
      <h1 className="mb-6 text-2xl font-extrabold text-brand-white">
        Hi {profile?.full_name?.split(' ')[0] || 'there'} 👋
      </h1>

      {loading ? (
        <div className="flex justify-center pt-10">
          <Spinner light />
        </div>
      ) : error ? (
        <ErrorBox error={error} />
      ) : todaysJobs.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          <p className="mb-3 text-sm font-semibold text-white/50">
            {todaysJobs.length} survey{todaysJobs.length > 1 ? 's' : ''} today
          </p>
          <div className="space-y-3">
            {todaysJobs.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center">
      <p className="text-base font-semibold text-brand-white">No surveys today</p>
      <p className="mt-1 text-sm text-white/50">
        Jobs assigned for today will appear here.
      </p>
    </div>
  )
}

function ErrorBox({ error }) {
  return (
    <div className="rounded-xl border border-status-declined/30 bg-status-declined/10 p-5 text-center text-sm font-medium text-status-declined">
      Couldn’t load jobs: {error}
    </div>
  )
}
