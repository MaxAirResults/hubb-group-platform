import SurveyorPay from '../SurveyorPay'
import Pay from '../../../../pages/office/Pay'
import Timesheets from '../../../../pages/office/Timesheets'
import { SectionHeader, useTab } from './Tabs'

const TABS = [{ key: 'surveyors', label: 'Surveyors' }, { key: 'engineers', label: 'Engineers' }, { key: 'timesheets', label: 'Timesheets' }]

export default function PayHub() {
  const [tab, setTab] = useTab(TABS)
  return (
    <>
      <SectionHeader title="Pay" subtitle="Surveyor fees and commission, engineer pay, monthly timesheets" tabs={TABS} tab={tab} onTab={setTab} />
      {tab === 'surveyors' && <SurveyorPay />}
      {tab === 'engineers' && <div className="p-6 lg:p-8"><Pay /></div>}
      {tab === 'timesheets' && <div className="p-6 lg:p-8"><Timesheets /></div>}
    </>
  )
}
