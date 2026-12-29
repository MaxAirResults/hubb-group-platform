import { useStore, setIntegration, loadAll } from '../../data/store'
import { apiCall } from '../../lib/api'
import { Field, TextInput } from '../../components/form'
import { integrationsIn } from '../../data/queries'
import { PROVIDERS } from '../../data/seed'
import { useDivision } from '../../context/DivisionContext'
import { useState } from 'react'
import { Card, PageHeader, Button, Pill } from '../../components/ui'

// Each division has its OWN Xero, GHL, Stripe and WhatsApp. In the real app
// "Connect" starts that provider's OAuth and the tokens land in a
// service-role-only table keyed (division, provider). The browser only ever
// gets what this page shows: connected or not, and the account name.
export default function Integrations() {
  const s = useStore()
  const { division, isAll } = useDivision()
  const list = isAll ? s.divisions.filter((d) => d.active) : [division]

  return (
    <>
      <PageHeader title="Integrations"
        subtitle={isAll ? "Every division's connections, side by side" : `${division.name} - its own accounts, separate from every other division`} />
      <div className={`grid gap-5 ${isAll ? 'lg:grid-cols-2' : ''}`}>
        {list.map((d) => <Panel key={d.id} division={d} rows={integrationsIn(s, d.id)} />)}
      </div>
      <p className="mt-5 text-xs leading-relaxed text-white/40">
        Credentials are stored per division, not in one shared config. Every invoice, message and payment carries the
        division it came from, so a Leak Detection invoice cannot land in Property Care's books.
      </p>
    </>
  )
}

function Panel({ division, rows }) {
  const [note, setNote] = useState('')
  const [emailForm, setEmailForm] = useState(false)
  const pc = division.slug === 'property_care'
  const toggle = async (r) => {
    // Property Care's Xero connection lives in the surveys section (ported from the survey app).
    if (pc && r.provider === 'xero') { window.location.assign('/office/surveys/settings'); return }
    if (pc && r.provider === 'stripe') { setNote('Stripe for Property Care is connected through the server keys and is already live for survey fees, deposits and balances.'); return }
    if (r.provider === 'email') {
      if (r.connected) { try { await apiCall('/api/connect-email', { method: 'DELETE', body: { division_id: division.id } }); await loadAll() } catch (e) { setNote(e.message) } }
      else setEmailForm(true)
      return
    }
    try { await setIntegration(division.id, r.provider, !r.connected) } catch (e) { setNote(e.message) }
  }
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-white/10 px-5 py-3.5" style={{ borderLeft: `3px solid ${division.accent}` }}>
        <h2 className="text-sm font-bold text-white">{division.name}</h2>
        <p className="text-[11px] text-white/40">{division.legal_entity}</p>
      </div>
      {rows.map((r) => {
        const meta = PROVIDERS[r.provider]
        return (
          <div key={r.provider} className="flex items-start gap-4 border-b border-white/5 px-5 py-4 last:border-0">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-bold text-white">
                {meta.label} {r.connected ? <Pill tone="green">Connected</Pill> : <Pill tone="amber">Not connected</Pill>}
              </p>
              <p className="mt-0.5 text-xs text-white/45">{meta.blurb}</p>
              <p className="mt-1 text-[11px] text-white/35">{r.connected ? r.account : pc && r.provider === 'xero' ? 'Connect under Surveys → Survey settings → Accounting (Xero)' : pc && r.provider === 'stripe' ? 'Live via the server keys' : r.note}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => toggle(r)}>
              {r.connected ? 'Disconnect' : 'Connect'}
            </Button>
          </div>
        )
      })}
      {emailForm && <EmailForm division={division} onDone={() => setEmailForm(false)} />}
      {note && <p className="px-5 py-3 text-xs text-amber-200">{note}</p>}
    </Card>
  )
}

// Gmail address + app password. The server checks the login and emails you a
// test before it saves anything.
function EmailForm({ division, onDone }) {
  const [f, setF] = useState({ user: division.company?.email || '', pass: '', from_name: division.legal_entity })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const save = async () => {
    setBusy(true); setMsg('')
    try {
      const r = await apiCall('/api/connect-email', { body: { division_id: division.id, ...f } })
      await loadAll(); setMsg(`Connected. A test email has gone to ${r.sent_to}.`); setTimeout(onDone, 1500)
    } catch (e) { setMsg(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="border-t border-white/10 bg-white/[0.03] px-5 py-4">
      <p className="mb-3 text-xs text-white/50">Use a Gmail / Google Workspace address. The password is an <span className="text-white/80">app password</span> from the Google account (Security → 2-step verification → App passwords), not the normal login.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Gmail address" className="mb-0"><TextInput type="email" value={f.user} onChange={set('user')} placeholder="leaks@hubbgroupltd.co.uk" /></Field>
        <Field label="App password" className="mb-0"><TextInput type="password" value={f.pass} onChange={set('pass')} placeholder="16 characters" autoComplete="new-password" /></Field>
        <Field label="Send as" className="mb-0"><TextInput value={f.from_name} onChange={set('from_name')} /></Field>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button size="sm" disabled={busy || !f.user || !f.pass} onClick={save}>{busy ? 'Checking…' : 'Connect and send me a test'}</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
        {msg && <span className="text-xs text-white/60">{msg}</span>}
      </div>
    </div>
  )
}
