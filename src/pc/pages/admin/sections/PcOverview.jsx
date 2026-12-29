import { useMemo } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useStore } from '../../../../data/store'
import { jobsIn } from '../../../../data/queries'
import { useDivision } from '../../../../context/DivisionContext'
import { SectionHeader, useTab } from './Tabs'
import SurveyorStats from './SurveyorStats'

const TABS = [{ key: 'overview', label: 'Overview' }]
const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(n || 0)
const WON = ['accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid']

// Property Care at a glance: the three sections side by side, plus the assistant.
export default function PcOverview() {
  const { jobs = [], quotesByJob = {}, profilesById = {}, surveyData = [] } = useOutletContext()
  const s = useStore()
  const { divisionId } = useDivision()
  const works = useMemo(() => jobsIn(s, divisionId).filter((j) => !['paid', 'lost'].includes(j.status)), [s, divisionId])
  const tabs = TABS
  const [tab, setTab] = useTab(tabs)
  const today = new Date().toISOString().slice(0, 10)
  const week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  const col = (list) => ({
    booked: list.filter((j) => j.status === 'booked' && j.survey_date >= today && j.survey_date <= week).length,
    approve: list.filter((j) => j.status === 'quote_pending_approval').length,
    out: list.filter((j) => j.pipeline_stage === 'quote_sent').length,
    won: list.filter((j) => WON.includes(j.pipeline_stage)).length,
    value: list.filter((j) => WON.includes(j.pipeline_stage)).reduce((t, j) => t + (Number(quotesByJob[j.id]?.total_inc_vat) || 0), 0),
  })
  const free = col(jobs.filter((j) => j.survey_type === 'free'))
  const paid = col(jobs.filter((j) => j.survey_type !== 'free'))
  const w = {
    plan: works.filter((j) => ['accepted', 'materials'].includes(j.status)).length,
    booked: works.filter((j) => j.status === 'works_booked').length,
    live: works.filter((j) => ['in_progress', 'snagging'].includes(j.status)).length,
    done: works.filter((j) => j.status === 'works_complete').length,
    value: works.reduce((t, j) => t + (Number(j.works_value) || 0), 0),
  }
  return (
    <>
      <SectionHeader title="Property Care" subtitle="Free surveys, paid surveys and remedial works" tabs={tabs} tab={tab} onTab={setTab} />
      {tab === 'overview' && (<>
        <div className="grid gap-4 p-6 lg:grid-cols-3 lg:p-8">
          <Col title="Free surveys" to="/office/surveys/free" rows={[['Booked this week', free.booked], ['Quotes to approve', free.approve], ['Quotes with customers', free.out], ['Won', `${free.won} · ${gbp(free.value)}`]]} />
          <Col title="Paid surveys" to="/office/surveys/paid" rows={[['Booked this week', paid.booked], ['Quotes to approve', paid.approve], ['Quotes with customers', paid.out], ['Won', `${paid.won} · ${gbp(paid.value)}`]]} />
          <Col title="Remedial works" to="/office/surveys/works" rows={[['To plan', w.plan], ['Booked', w.booked], ['On site', w.live], ['Complete, to invoice', w.done], ['Open value ex VAT', gbp(w.value)]]} />
        </div>
        <SurveyorStats jobs={jobs} quotesByJob={quotesByJob} profilesById={profilesById} surveyData={surveyData} />
      </>)}
    </>
  )
}

const Col = ({ title, to, rows }) => (
  <Link to={to} className="rounded-xl border border-white/10 bg-white/5 p-5 hover:bg-white/10">
    <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-brand-yellow">{title}</h2>
    <dl className="space-y-2">
      {rows.map(([l, v]) => <div key={l} className="flex items-baseline justify-between gap-3"><dt className="text-sm text-white/60">{l}</dt><dd className="text-base font-extrabold text-brand-white tabular">{v}</dd></div>)}
    </dl>
    <p className="mt-4 text-xs font-semibold text-white/40">Open →</p>
  </Link>
)
