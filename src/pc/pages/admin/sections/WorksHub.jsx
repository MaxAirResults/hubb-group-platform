import Board from '../../../../pages/office/Board'
import Schedule from '../../../../pages/office/Schedule'
import Materials from '../../../../pages/office/Materials'
import Jobs from '../../../../pages/office/Jobs'
import Guarantees from '../Guarantees'
import { SectionHeader, useTab } from './Tabs'

const TABS = [{ key: 'board', label: 'Board' }, { key: 'schedule', label: 'Schedule' }, { key: 'materials', label: 'Materials' }, { key: 'list', label: 'All works' }, { key: 'guarantees', label: 'Guarantees' }]

// Remedial works: from "quote won" to paid. One board, one schedule, one materials list.
export default function WorksHub() {
  const [tab, setTab] = useTab(TABS)
  return (
    <>
      <SectionHeader title="Remedial works" subtitle="Won quotes become jobs here. Plan, book the crew, order materials, log the days." tabs={TABS} tab={tab} onTab={setTab} />
      <div className="p-6 lg:p-8">
        {tab === 'board' && <Board />}
        {tab === 'schedule' && <Schedule />}
        {tab === 'materials' && <Materials />}
        {tab === 'list' && <Jobs />}
        {tab === 'guarantees' && <Guarantees />}
      </div>
    </>
  )
}
