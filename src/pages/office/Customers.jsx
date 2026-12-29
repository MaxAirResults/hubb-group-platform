import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useStore } from '../../data/store'
import { customersIn, divisionById } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { isWorks } from '../../lib/status'
import { supabase } from '../../lib/supabase'
import { fmtDay } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Empty, Pill } from '../../components/ui'
import StatusBadge from '../../components/StatusBadge'
import { SearchIcon } from '../../components/icons'
import { groupCustomers, customerKey } from '../../lib/customers'

// One record per customer, pulled together from their jobs. Loss adjusters
// and housing associations show up here with everything they've sent us.
export default function Customers() {
  const s = useStore()
  const { division, isAll, divisionId } = useDivision()
  const [q, setQ] = useState('')
  const navigate = useNavigate()
  const base = customersIn(s, isAll ? null : divisionId)
  // Property Care: survey customers belong here too (they live in survey_jobs until they become works)
  const [surveys, setSurveys] = useState([])
  const pc = !isAll && isWorks(division?.slug)
  useEffect(() => {
    if (!pc || !supabase) { setSurveys([]); return }
    supabase.from('survey_jobs').select('id, job_number, customer_name, customer_phone, customer_email, property_address, property_postcode, survey_date, pipeline_stage, status, survey_type, created_at')
      .then(({ data }) => setSurveys(data || []))
  }, [pc])
  const all = useMemo(() => {
    // Works jobs (with billing from the store) and surveys, grouped by shared phone or email
    const workJobs = base.flatMap((c) => c.jobs.map((j) => ({ ...j, _c: c })))
    const groups = groupCustomers([...workJobs.map((j) => ({ ...j, _kind: 'works' })), ...surveys.map((j) => ({ ...j, _kind: 'survey' }))])
    return groups.map((g) => {
      const jobs = g.records.filter((r) => r._kind === 'works'), svs = g.records.filter((r) => r._kind === 'survey')
      const head = jobs[0] || svs[0]
      const cs = [...new Set(jobs.map((j) => j._c))]
      const last = [...jobs.map((j) => j.scheduled_date || j.created_at.slice(0, 10)), ...svs.map((j) => j.survey_date || j.created_at.slice(0, 10))].sort().slice(-1)[0]
      return { key: customerKey(head), name: head.customer_name, phone: head.customer_phone, email: head.customer_email, source: jobs.length ? (cs[0]?.source || 'Works') : svs.some((x) => x.survey_type === 'free') ? 'Free survey' : 'Paid survey',
        jobs, surveys: svs, billed: cs.reduce((t, c) => t + c.billed, 0), outstanding: cs.reduce((t, c) => t + c.outstanding, 0), last,
        addresses: [...new Set([...jobs.map((j) => `${j.address}, ${j.postcode}`), ...svs.map((j) => `${j.property_address}, ${j.property_postcode}`)])] }
    }).sort((a, b) => String(b.last).localeCompare(String(a.last)))
  }, [base, surveys])
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return all.filter((c) => !t || [c.name, c.phone, c.email, ...c.addresses].join(' ').toLowerCase().includes(t))
  }, [all, q])

  return (
    <>
      <PageHeader title="Customers" subtitle={`${all.length} ${isAll ? 'across the group' : `in ${division.name}`} · ${all.filter((c) => c.jobs.length > 1).length} repeat`} />
      <div className="relative mb-4 max-w-md">
        <SearchIcon width="16" height="16" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/35" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone, email or address"
          className="w-full rounded-xl border border-white/15 bg-white/5 py-2.5 pl-9 pr-3 text-sm text-white placeholder-white/35 outline-none focus:border-white/30" />
      </div>
      <Card>
        {list.length ? list.map((c) => {
          const isOpen = false
          return (
            <div key={c.key} className="border-b border-white/5 last:border-0">
              <button onClick={() => navigate(`/office/customers/${encodeURIComponent(c.key)}`)} className="flex w-full flex-wrap items-center gap-4 px-5 py-3.5 text-left hover:bg-white/[0.04]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-extrabold text-white">{c.name.charAt(0)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-bold text-white">{c.name}{c.jobs.length > 1 && <Pill tone="accent">{c.jobs.length} jobs</Pill>}</span>
                  <span className="block truncate text-xs text-white/40">{c.phone}{c.email ? ` · ${c.email}` : ''} · {c.source}{(c.surveys || []).length ? ` · ${(c.surveys || []).filter((x) => x.survey_type === 'free').length} free / ${(c.surveys || []).filter((x) => x.survey_type !== 'free').length} paid survey` : ''}</span>
                </span>
                <span className="hidden w-28 text-xs text-white/50 sm:block">Last {fmtDay(c.last)}</span>
                <span className="w-24 text-right text-sm tabular text-white/70">{formatGBP(c.billed)}</span>
                <span className={`w-24 text-right text-sm font-bold tabular ${c.outstanding ? 'text-amber-300' : 'text-white/30'}`}>{c.outstanding ? formatGBP(c.outstanding) : '-'}</span>
              </button>
              {isOpen && (
                <div className="bg-white/[0.02] px-5 py-3">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">Jobs</p>
                  <ul className="space-y-1.5">
                    {c.jobs.map((j) => (
                      <li key={j.id}>
                        <Link to={`/office/job/${j.id}`} className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                          <span className="w-28 text-xs text-white/40">{j.job_number}</span>
                          <span className="min-w-0 flex-1 truncate text-white/80">{j.address}, {j.postcode}</span>
                          <span className="text-xs text-white/40">{fmtDay(j.scheduled_date)}</span>
                          <StatusBadge slug={divisionById(s, j.division_id)?.slug} status={j.status} />
                        </Link>
                      </li>
                    ))}
                    {(c.surveys || []).map((sj) => (
                      <Link key={sj.id} to={`/office/surveys/job/${sj.id}`} className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                        <span className="w-28 text-xs text-white/40">{sj.job_number}</span>
                        <span className="min-w-0 flex-1 truncate text-white/80">{sj.property_address}, {sj.property_postcode}</span>
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white/70">{sj.survey_type === 'free' ? 'Free survey' : 'Paid survey'} · {(sj.pipeline_stage || sj.status || '').replace(/_/g, ' ')}</span>
                      </Link>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )
        }) : <Empty>No customers match.</Empty>}
      </Card>
      <p className="mt-4 text-xs text-white/40">Billed = everything invoiced. Outstanding = raised and not yet paid. Customers are matched on phone or email, so the same adjuster's claims group together.</p>
    </>
  )
}
