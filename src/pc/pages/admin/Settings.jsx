import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import Spinner from '../../components/Spinner'
import { pushStatus, enablePush, sendTestPush, isIOS, isStandalone } from '../../lib/push'

// Single source of truth for the legal entity + guarantee terms version.
// These feed the guarantee certificate — placeholders block issuing until set.
export default function Settings() {
  const [s, setS] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [xero, setXero] = useState(null)
  const connectXero = async () => { const { data: { session } } = await supabase.auth.getSession(); const r = await fetch('/api/pc/xero-callback?action=begin', { headers: { Authorization: `Bearer ${session?.access_token || ''}` } }); const d = await r.json().catch(() => ({})); if (d.url) window.location.href = d.url; else alert(d.error || 'Could not start the Xero connection') }
  const [xeroMsg, setXeroMsg] = useState('')
  const [pushState, setPushState] = useState('off') // off | enabled | denied | unsupported
  const [pushBusy, setPushBusy] = useState(false)
  const [pushErr, setPushErr] = useState('')
  const [pushIosHint, setPushIosHint] = useState(false)

  useEffect(() => {
    supabase.from('pc_settings').select('*').eq('id', true).maybeSingle().then(({ data }) => setS(data || { id: true }))
    loadXero()
    // Surface the outcome of a just-completed Xero connection (callback redirect).
    const p = new URLSearchParams(window.location.search)
    if (p.get('xero') === 'connected') setXeroMsg(`Xero connected${p.get('org') ? ` to ${p.get('org')}` : ''} ✓`)
    else if (p.get('xero') === 'error') setXeroMsg(`Xero connection failed: ${p.get('msg') || 'unknown error'}`)
    if (p.get('xero')) window.history.replaceState({}, '', '/office/surveys/settings')
  }, [])

  async function loadXero() {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/xero-callback?action=status', { headers: { Authorization: `Bearer ${session?.access_token || ''}` } })
      // (connect is started by connectXero below: an authenticated call that returns Xero's consent URL)
      if (r.ok) setXero(await r.json())
    } catch { /* leave null */ }
  }

  useEffect(() => { pushStatus().then(setPushState) }, [])

  async function doEnablePush() {
    setPushBusy(true); setPushErr(''); setPushIosHint(false)
    try {
      if (pushState === 'enabled') {
        await sendTestPush()
        setPushErr('')
      } else {
        await enablePush()
        setPushState('enabled')
      }
    } catch (e) {
      setPushErr(e.message)
      if (isIOS() && !isStandalone()) setPushIosHint(true)
    } finally {
      setPushBusy(false)
    }
  }

  function set(field, value) {
    setS((p) => ({ ...p, [field]: value }))
    setSaved(false)
  }

  async function save() {
    setSaving(true); setError('')
    const { error: e } = await supabase.from('pc_settings').upsert({
      id: true,
      legal_entity_name: s.legal_entity_name || null,
      company_number: s.company_number || null,
      registered_office: s.registered_office || null,
      telephone: s.telephone || null,
      email: s.email || null,
      current_terms_version: s.current_terms_version || null,
      quote_signoff_limit: s.quote_signoff_limit === '' || s.quote_signoff_limit == null ? null : Number(s.quote_signoff_limit),
      deposit_pct: s.deposit_pct === '' || s.deposit_pct == null ? 20 : Number(s.deposit_pct),
      quote_valid_days: s.quote_valid_days === '' || s.quote_valid_days == null ? 30 : Number(s.quote_valid_days),
      updated_at: new Date().toISOString(),
    })
    if (e) setError(e.message)
    else {
      setSaved(true)
      // one set of company details: mirror onto the division so group documents and the surveys agree
      if (pcDivisionId) { try { await setCompany(pcDivisionId, { address: s.registered_office || '', phone: s.telephone || '', email: s.email || '', company_no: s.company_number || '' }) } catch { /* non-fatal */ } }
    }
    setSaving(false)
  }

  if (!s) return <div className="flex min-h-full items-center justify-center"><Spinner light /></div>

  const placeholderCo = /placeholder/i.test(s.company_number || '')
  const draftTerms = /draft/i.test(s.current_terms_version || '')
  const field = (label, key, hint) => (
    <label className="block text-sm text-white/60">
      {label}
      <input
        value={s[key] ?? ''}
        onChange={(e) => set(key, e.target.value)}
        className="mt-1 block w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-brand-white outline-none focus:border-brand-yellow"
      />
      {hint && <span className="mt-1 block text-xs text-white/30">{hint}</span>}
    </label>
  )

  return (
    <div className="p-6 lg:p-8">
      <h1 className="text-2xl font-extrabold text-brand-white">Settings</h1>
      <p className="mt-1 text-white/60">Company details used across documents and the guarantee certificate.</p>

      {(placeholderCo || draftTerms) && (
        <p className="mt-4 rounded-lg bg-status-pending/15 px-3 py-2 text-sm font-medium text-status-pending">
          ⚠ The company number and/or terms version are still placeholders — real certificates cannot be issued until these are set to the real values.
        </p>
      )}
      {error && <p className="mt-4 rounded-lg bg-status-declined/15 px-3 py-2 text-sm font-medium text-status-declined">{error}</p>}

      <div className="mt-6 grid max-w-2xl gap-4">
        {field('Legal entity name', 'legal_entity_name', 'e.g. HUBB Group Property Care Ltd')}
        {field('Companies House number', 'company_number', 'The registered company number that appears on guarantees')}
        {field('Registered office', 'registered_office')}
        {field('Telephone', 'telephone')}
        {field('Email', 'email')}
        {field('Guarantee terms version', 'current_terms_version', 'e.g. v1.0 — the version the customer signs against')}
      </div>

      <section className="rounded-xl border border-white/10 bg-white/5 p-5">
        <h2 className="text-lg font-bold text-brand-white">Quotes</h2>
        <p className="mt-1 text-sm text-white/50">Rules for the on-site quote generator.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {field('Sign-off limit (£ inc VAT)', 'quote_signoff_limit', 'Quotes above this need office approval before they can be sent. Leave blank and every quote needs approval.')}
          {field('Deposit (%)', 'deposit_pct', 'Default 20. Shown on the quote as the deposit to book.')}
          {field('Quote valid for (days)', 'quote_valid_days', 'Default 30.')}
        </div>
      </section>

      <div className="mt-6 flex items-center gap-3">
        <button onClick={save} disabled={saving} className="rounded-xl bg-brand-yellow px-6 py-3 text-sm font-bold text-brand-black disabled:opacity-60">
          {saving ? 'Saving…' : 'Save settings'}
        </button>
        {saved && <span className="text-sm font-medium text-status-approved">Saved ✓</span>}
      </div>

      {/* ── Accounting: Xero connection ── */}
      <div className="mt-10 max-w-2xl border-t border-white/10 pt-8">
        <h2 className="text-lg font-bold text-brand-white">Accounting (Xero)</h2>
        <p className="mt-1 text-sm text-white/60">
          Connect your Property Care Xero so survey-fee invoices are raised automatically and marked paid when the customer pays.
        </p>

        {xeroMsg && (
          <p className={`mt-4 rounded-lg px-3 py-2 text-sm font-medium ${/failed/i.test(xeroMsg) ? 'bg-status-declined/15 text-status-declined' : 'bg-status-approved/15 text-status-approved'}`}>
            {xeroMsg}
          </p>
        )}

        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-5">
          {!xero ? (
            <p className="text-sm text-white/50">Checking connection…</p>
          ) : !xero.configured ? (
            <p className="text-sm text-status-pending">Xero is not set up on the server yet (awaiting app credentials).</p>
          ) : xero.connected ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-status-approved">● Connected{xero.tenantName ? ` — ${xero.tenantName}` : ''}</p>
                {xero.connectedAt && <p className="text-xs text-white/40">Since {new Date(xero.connectedAt).toLocaleDateString('en-GB')}</p>}
              </div>
              <button onClick={connectXero} className="rounded-lg border border-white/20 px-4 py-2 text-sm font-semibold text-brand-white hover:bg-white/5">Reconnect</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-white/60">Not connected yet.</p>
              <button onClick={connectXero} className="rounded-lg bg-brand-yellow px-4 py-2 text-sm font-bold text-brand-black">Connect Xero</button>
            </div>
          )}
        </div>
      </div>

      {/* ── Phone / device push notifications ── */}
      <div className="mt-10 max-w-2xl border-t border-white/10 pt-8">
        <h2 className="text-lg font-bold text-brand-white">Phone notifications</h2>
        <p className="mt-1 text-sm text-white/60">
          Get alerts (and soon, items to approve) pushed to this device. Enable it on each device you want notified.
        </p>
        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-5">
          {pushState === 'unsupported' ? (
            <p className="text-sm text-white/50">This browser does not support push notifications.</p>
          ) : pushState === 'enabled' ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold text-status-approved">● Notifications are on for this device</p>
              <button onClick={doEnablePush} disabled={pushBusy} className="rounded-lg border border-white/20 px-4 py-2 text-sm font-semibold text-brand-white hover:bg-white/5 disabled:opacity-50">Send test</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-white/60">{pushState === 'denied' ? 'Blocked — allow notifications for this app in your device settings, then reload.' : 'Not enabled on this device.'}</p>
              <button onClick={doEnablePush} disabled={pushBusy || pushState === 'denied'} className="rounded-lg bg-brand-yellow px-4 py-2 text-sm font-bold text-brand-black disabled:opacity-50">
                {pushBusy ? 'Enabling…' : 'Enable notifications'}
              </button>
            </div>
          )}
          {pushIosHint && (
            <p className="mt-3 rounded-lg bg-status-pending/10 px-3 py-2 text-xs text-status-pending">
              On iPhone: tap the Share icon in Safari → <b>Add to Home Screen</b>, open the app from your Home Screen, then come back here and enable.
            </p>
          )}
          {pushErr && <p className="mt-3 text-sm text-status-declined">{pushErr}</p>}
        </div>
      </div>
    </div>
  )
}
