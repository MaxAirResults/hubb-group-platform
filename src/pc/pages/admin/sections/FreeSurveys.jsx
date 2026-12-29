import { useMemo } from 'react'
import { useOutletContext } from 'react-router-dom'
import { PcScopeProvider } from '../../../context/scope'
import Pipeline from '../Pipeline'
import AdminJobs from '../AdminJobs'
import { SectionHeader, Stat, useTab } from './Tabs'

const TABS = [{ key: 'board', label: 'Board' }, { key: 'jobs', label: 'All free surveys' }, { key: 'approve', label: 'Quotes to approve' }]

// David's section: free surveys quoted in the home.
export default function FreeSurveys() {
  const { jobs = [], quotesByJob = {} } = useOutletContext()
  const mine = useMemo(() => jobs.filter((j) => j.survey_type === 'free'), [jobs])
  const today = new Date().toISOString().slice(0, 10)
  const upcoming = mine.filter((j) => j.status === 'booked' && j.survey_date >= today).length
  const toApprove = mine.filter((j) => j.status === 'quote_pending_approval').length
  const quoted = mine.filter((j) => ['quote_sent', 'accepted', 'declined'].includes(j.status) || ['accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid', 'lost'].includes(j.pipeline_stage)).length
  const won = mine.filter((j) => ['accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid'].includes(j.pipeline_stage)).length
  const wonValue = mine.filter((j) => ['accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid'].includes(j.pipeline_stage)).reduce((t, j) => t + (Number(quotesByJob[j.id]?.total_inc_vat) || 0), 0)
  const [tab, setTab] = useTab(TABS.map((t) => (t.key === 'approve' ? { ...t, count: toApprove } : t)))
  return (
    <PcScopeProvider scope="free">
      <SectionHeader title="Free surveys" subtitle="Booked from the Free Home Survey calendar, quoted on site" tabs={TABS.map((t) => (t.key === 'approve' ? { ...t, count: toApprove } : t))} tab={tab} onTab={setTab} />
      {tab === 'board' && (
        <div className="grid grid-cols-2 gap-3 px-6 pt-5 sm:grid-cols-4 lg:px-8">
          <Stat label="Booked, coming up" value={upcoming} />
          <Stat label="Quotes to approve" value={toApprove} />
          <Stat label="Quoted" value={quoted} hint={quoted ? `${Math.round((won / quoted) * 100)}% won` : ''} />
          <Stat label="Won" value={won} hint={wonValue ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(wonValue) + ' inc VAT' : ''} />
        </div>
      )}
      {tab === 'board' && <Pipeline />}
      {tab === 'jobs' && <AdminJobs title="Free surveys" />}
      {tab === 'approve' && <AdminJobs title="Free survey quotes to approve" fixedStatus="quote_pending_approval" />}
    </PcScopeProvider>
  )
}
