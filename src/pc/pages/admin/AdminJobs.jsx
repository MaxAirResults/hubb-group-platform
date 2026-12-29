import { useMemo, useState } from 'react'
import { useOutletContext, useNavigate } from 'react-router-dom'
import { usePcScope, inScope } from '../../context/scope'
import StatusBadge from '../../components/StatusBadge'
import { STATUS } from '../../lib/status'
import { formatGBP } from '../../lib/money'
import { SearchIcon } from '../../components/icons'

// Reusable jobs table. `fixedStatus` locks it to one status (Pending / Sent views).
export default function AdminJobs({ title = 'All Jobs', fixedStatus = null }) {
  const { jobs: allJobs, quotesByJob, profilesById } = useOutletContext()
  const scope = usePcScope()
  const jobs = useMemo(() => (allJobs || []).filter((j) => inScope(j, scope)), [allJobs, scope])
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [surveyor, setSurveyor] = useState('all')

  const surveyors = useMemo(
    () =>
      Object.values(profilesById).filter((p) => p.role === 'surveyor'),
    [profilesById]
  )

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return jobs.filter((j) => {
      if (fixedStatus && j.status !== fixedStatus) return false
      if (!fixedStatus && status !== 'all' && j.status !== status) return false
      if (surveyor !== 'all' && j.assigned_surveyor_id !== surveyor) return false
      if (!q) return true
      return (
        j.customer_name?.toLowerCase().includes(q) ||
        j.property_address?.toLowerCase().includes(q) ||
        j.property_postcode?.toLowerCase().includes(q) ||
        j.job_number?.toLowerCase().includes(q)
      )
    })
  }, [jobs, fixedStatus, status, surveyor, query])

  return (
    <div className="p-6 lg:p-8">
      <h1 className="mb-6 text-2xl font-extrabold text-brand-white">
        {title}
        <span className="ml-2 text-lg font-semibold text-white/40">
          ({rows.length})
        </span>
      </h1>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40">
            <SearchIcon />
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer, address, job no."
            className="w-full rounded-xl border border-white/15 bg-white/5 py-2.5 pl-10 pr-4 text-sm text-brand-white placeholder-white/40 outline-none focus:border-brand-yellow"
          />
        </div>
        {!fixedStatus && (
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow"
          >
            <option value="all">All statuses</option>
            {Object.entries(STATUS).map(([v, m]) => (
              <option key={v} value={v}>
                {m.label}
              </option>
            ))}
          </select>
        )}
        <select
          value={surveyor}
          onChange={(e) => setSurveyor(e.target.value)}
          className="rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow"
        >
          <option value="all">All surveyors</option>
          {surveyors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.full_name}
            </option>
          ))}
        </select>
      </div>

      {/* Mobile: stacked cards */}
      <div className="space-y-2 lg:hidden">
        {rows.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-sm text-white/50">No jobs match.</p>
        ) : (
          rows.map((j) => {
            const quote = quotesByJob[j.id]
            return (
              <button
                key={j.id}
                onClick={() => navigate(`/office/surveys/job/${j.id}`)}
                className="w-full rounded-xl border border-white/10 bg-white/5 p-4 text-left active:bg-white/10"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold text-brand-white">{j.customer_name}</p>
                    <p className="text-xs font-semibold text-brand-yellow">{j.job_number}</p>
                  </div>
                  <StatusBadge status={j.status} />
                </div>
                <p className="mt-2 truncate text-sm text-white/60">{j.property_address}, {j.property_postcode}</p>
                <div className="mt-2 flex items-center justify-between text-xs text-white/50">
                  <span>
                    {profilesById[j.assigned_surveyor_id]?.full_name || 'Unassigned'}
                    {j.survey_date ? ` · ${new Date(j.survey_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}
                  </span>
                  {quote?.total_inc_vat ? <span className="font-bold text-brand-white">{formatGBP(quote.total_inc_vat)}</span> : null}
                </div>
              </button>
            )
          })
        )}
      </div>

      {/* Desktop: table */}
      <div className="hidden overflow-x-auto rounded-xl border border-white/10 lg:block">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-white/5 text-xs uppercase tracking-wider text-white/50">
            <tr>
              <Th>Job No.</Th>
              <Th>Customer</Th>
              <Th>Address</Th>
              <Th>Surveyor</Th>
              <Th>Survey Date</Th>
              <Th>Status</Th>
              <Th className="text-right">Quote Value</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-white/50">
                  No jobs match.
                </td>
              </tr>
            ) : (
              rows.map((j) => {
                const quote = quotesByJob[j.id]
                return (
                  <tr
                    key={j.id}
                    onClick={() => navigate(`/office/surveys/job/${j.id}`)}
                    className="cursor-pointer bg-neutral-950 transition hover:bg-white/5"
                  >
                    <Td className="font-semibold text-brand-yellow">{j.job_number}</Td>
                    <Td className="font-semibold text-brand-white">{j.customer_name}</Td>
                    <Td className="text-white/70">
                      {j.property_address}, {j.property_postcode}
                    </Td>
                    <Td className="text-white/70">
                      {profilesById[j.assigned_surveyor_id]?.full_name || '—'}
                    </Td>
                    <Td className="text-white/70">
                      {j.survey_date
                        ? new Date(j.survey_date).toLocaleDateString('en-GB', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })
                        : '—'}
                    </Td>
                    <Td>
                      <StatusBadge status={j.status} />
                    </Td>
                    <Td className="text-right font-semibold text-brand-white">
                      {quote?.total_inc_vat ? formatGBP(quote.total_inc_vat) : '—'}
                    </Td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Th({ children, className = '' }) {
  return <th className={`px-4 py-3 font-semibold ${className}`}>{children}</th>
}
function Td({ children, className = '' }) {
  return <td className={`px-4 py-3 ${className}`}>{children}</td>
}
