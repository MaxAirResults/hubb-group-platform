import { useMemo } from 'react'
import { useOutletContext } from 'react-router-dom'
import { PcScopeProvider } from '../../../context/scope'
import Pipeline from '../Pipeline'
import AdminJobs from '../AdminJobs'
import SurveyFees from '../SurveyFees'
import Guarantees from '../Guarantees'
import { SectionHeader, Stat, useTab } from './Tabs'

const TABS = [{ key: 'board', label: 'Board' }, { key: 'jobs', label: 'All paid surveys' }, { key: 'approve', label: 'Quotes to approve' }, { key: 'fees', label: 'Survey fees' }, { key: 'guarantees', label: 'Guarantees' }]

// The paid damp surveys: survey, fee, report, quote.
export default function PaidSurveys() {
  const { jobs = [] } = useOutletContext()
  const mine = useMemo(() => jobs.filter((j) => j.survey_type !== 'free'), [jobs])
  const today = new Date().toISOString().slice(0, 10)
  const upcoming = mine.filter((j) => j.status === 'booked' && j.survey_date >= today).length
  const toApprove = mine.filter((j) => j.status === 'quote_pending_approval').length
  const feeDue = mine.filter((j) => ['surveyed', 'quote_requested'].includes(j.pipeline_stage) && !j.survey_fee_paid_at && j.status !== 'cancelled').length
  const quotesOut = mine.filter((j) => j.pipeline_stage === 'quote_sent').length
  const tabs = TABS.map((t) => (t.key === 'approve' ? { ...t, count: toApprove } : t.key === 'fees' ? { ...t, count: feeDue } : t))
  const [tab, setTab] = useTab(tabs)
  return (
    <PcScopeProvider scope="paid">
      <SectionHeader title="Paid surveys" subtitle="Standard and advanced damp surveys with a written report" tabs={tabs} tab={tab} onTab={setTab} />
      {tab === 'board' && (
        <div className="grid grid-cols-2 gap-3 px-6 pt-5 sm:grid-cols-4 lg:px-8">
          <Stat label="Booked, coming up" value={upcoming} />
          <Stat label="Survey fee to collect" value={feeDue} />
          <Stat label="Quotes with customers" value={quotesOut} />
          <Stat label="Quotes to approve" value={toApprove} />
        </div>
      )}
      {tab === 'board' && <Pipeline />}
      {tab === 'jobs' && <AdminJobs title="Paid surveys" />}
      {tab === 'approve' && <AdminJobs title="Paid survey quotes to approve" fixedStatus="quote_pending_approval" />}
      {tab === 'fees' && <SurveyFees />}
      {tab === 'guarantees' && <Guarantees />}
    </PcScopeProvider>
  )
}
