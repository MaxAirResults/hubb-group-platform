import PcSettings from '../Settings'
import Integrations from '../../../../pages/office/Integrations'
import GroupSettings from '../../../../pages/office/Settings'
import Knowledge from '../Knowledge'
import AgentInstructions from '../AgentInstructions'
import { SectionHeader, useTab } from './Tabs'

const TABS = [{ key: 'company', label: 'Company, quotes & Xero' }, { key: 'connections', label: 'Connections' }, { key: 'templates', label: 'Message templates' }, { key: 'knowledge', label: 'Assistant: facts' }, { key: 'rules', label: 'Assistant: rules' }]

// One settings page for Property Care. Company details, quote rules and the Xero
// connection come from the surveys side; email/GHL/Stripe status and the message
// templates from the group side. Same data underneath, one door in.
export default function SettingsHub() {
  const [tab, setTab] = useTab(TABS)
  return (
    <>
      <SectionHeader title="Settings" subtitle="Everything Property Care is configured by, in one place" tabs={TABS} tab={tab} onTab={setTab} />
      {tab === 'company' && <PcSettings />}
      {tab === 'connections' && <div className="p-6 lg:p-8"><Integrations /></div>}
      {tab === 'templates' && <div className="p-6 lg:p-8"><GroupSettings templatesOnly /></div>}
      {tab === 'knowledge' && <Knowledge />}
      {tab === 'rules' && <AgentInstructions />}
    </>
  )
}
