import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../../data/store'
import { jobsIn } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { pipelineFor } from '../../lib/status'
import { Card, PageHeader, Empty } from '../../components/ui'
import JobRow from '../../components/JobRow'
import { SearchIcon, PlusIcon } from '../../components/icons'

export default function Jobs() {
  const s = useStore()
  const { division, isAll, divisionId } = useDivision()
  const all = jobsIn(s, isAll ? null : divisionId)
  const [status, setStatus] = useState('all')
  const [q, setQ] = useState('')
  const stages = isAll ? [] : pipelineFor(division.slug)

  const jobs = useMemo(() => {
    const t = q.trim().toLowerCase()
    return all
      .filter((j) => status === 'all' || j.status === status)
      .filter((j) => !t || [j.customer_name, j.job_number, j.address, j.postcode].join(' ').toLowerCase().includes(t))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  }, [all, status, q])

  return (
    <>
      <PageHeader
        title="All jobs"
        subtitle={`${jobs.length} of ${all.length}${isAll ? ' across the group' : ` in ${division.name}`}`}
        actions={!isAll && (
          <Link to="/office/jobs/new" className="accent-bg inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-black hover:brightness-110">
            <PlusIcon width="16" height="16" /> New job
          </Link>
        )}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <SearchIcon width="16" height="16" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/35" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Customer, job number, address or postcode"
            className="w-full rounded-xl border border-white/15 bg-white/5 py-2.5 pl-9 pr-3 text-sm text-white placeholder-white/35 outline-none focus:border-white/30" />
        </div>
        {stages.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <Chip on={status === 'all'} onClick={() => setStatus('all')}>All</Chip>
            {stages.map((st) => <Chip key={st.key} on={status === st.key} onClick={() => setStatus(st.key)}>{st.label}</Chip>)}
          </div>
        )}
      </div>

      <Card>
        {jobs.length ? jobs.map((j) => <JobRow key={j.id} job={j} showDivision={isAll} />) : <Empty>No jobs match.</Empty>}
      </Card>
    </>
  )
}

function Chip({ on, children, ...rest }) {
  return (
    <button className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? 'accent-bg border-transparent text-black' : 'border-white/15 text-white/60 hover:bg-white/5'}`} {...rest}>
      {children}
    </button>
  )
}
