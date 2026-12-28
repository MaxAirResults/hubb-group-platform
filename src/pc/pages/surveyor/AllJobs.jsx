import { useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import JobCard from '../../components/JobCard'
import Spinner from '../../components/Spinner'
import { SURVEYOR_FILTERS } from '../../lib/status'
import { SearchIcon } from '../../components/icons'

// Maps the "Complete" filter pill to the actual complete-ish statuses.
function matchesFilter(job, filter) {
  if (filter === 'all') return true
  if (filter === 'survey_complete') {
    return job.status !== 'booked' && job.status !== 'in_progress'
  }
  return job.status === filter
}

export default function AllJobs() {
  const { jobs, loading, error } = useOutletContext()
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return jobs.filter((j) => {
      if (!matchesFilter(j, filter)) return false
      if (!q) return true
      return (
        j.customer_name?.toLowerCase().includes(q) ||
        j.property_address?.toLowerCase().includes(q) ||
        j.property_postcode?.toLowerCase().includes(q) ||
        j.job_number?.toLowerCase().includes(q)
      )
    })
  }, [jobs, filter, query])

  return (
    <div className="mx-auto max-w-md px-5 pt-8">
      <h1 className="mb-4 text-2xl font-extrabold text-brand-white">All Jobs</h1>

      {/* Search */}
      <div className="relative mb-3">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40">
          <SearchIcon />
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, address or job no."
          className="w-full rounded-xl border border-white/15 bg-white/5 py-3 pl-10 pr-4 text-base text-brand-white placeholder-white/40 outline-none focus:border-brand-yellow"
        />
      </div>

      {/* Status filter pills */}
      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {SURVEYOR_FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setFilter(f.value)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${
              filter === f.value
                ? 'bg-brand-yellow text-brand-black'
                : 'bg-white/10 text-white/70'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center pt-10">
          <Spinner light />
        </div>
      ) : error ? (
        <div className="rounded-xl border border-status-declined/30 bg-status-declined/10 p-5 text-center text-sm font-medium text-status-declined">
          Couldn’t load jobs: {error}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center text-sm text-white/50">
          No jobs match.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      )}
    </div>
  )
}
