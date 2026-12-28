import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { evaluateGates } from '../../lib/guarantee'

const BUCKET = 'survey-files'
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

// Office-only guarantee panel for a job: record completion + payment, see the
// blockers, issue the certificate, download / transfer / void.
export default function GuaranteePanel({ job, survey, lines, onJobUpdate }) {
  const [settings, setSettings] = useState(null)
  const [guarantee, setGuarantee] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [completion, setCompletion] = useState(job.practical_completion_date || '')
  const [payment, setPayment] = useState(job.payment_received_at ? job.payment_received_at.slice(0, 10) : '')

  const [showIssue, setShowIssue] = useState(false)
  const [mfr, setMfr] = useState(false)
  const [mfrProvider, setMfrProvider] = useState('')
  const [mfrRef, setMfrRef] = useState('')
  const [ibgProvider, setIbgProvider] = useState('')
  const [ibgPolicy, setIbgPolicy] = useState('')
  const [ibgTerm, setIbgTerm] = useState('')

  const load = useCallback(async () => {
    const { data: s } = await supabase.from('pc_settings').select('*').eq('id', true).maybeSingle()
    setSettings(s)
    const { data: g } = await supabase
      .from('guarantees').select('*').eq('job_id', job.id)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    setGuarantee(g)
  }, [job.id])
  useEffect(() => { load() }, [load])

  async function saveDates() {
    setBusy(true); setError('')
    const upd = {
      practical_completion_date: completion || null,
      payment_received_at: payment ? new Date(payment).toISOString() : null,
    }
    const { error: e } = await supabase.from('survey_jobs').update(upd).eq('id', job.id)
    if (e) setError(e.message)
    else onJobUpdate?.(upd)
    setBusy(false)
  }

  const existingIssued = guarantee?.status === 'issued' ? guarantee : null
  const jobForGate = {
    ...job,
    practical_completion_date: completion || null,
    payment_received_at: payment ? new Date(payment).toISOString() : null,
  }
  const gate = settings
    ? evaluateGates({ job: jobForGate, survey, lines, settings, existingIssued })
    : { ok: false, blockers: ['Loading…'] }

  async function issue() {
    setBusy(true); setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/issue-guarantee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({
          jobId: job.id,
          hasManufacturerGuarantee: mfr,
          manufacturerProvider: mfrProvider || null,
          manufacturerRef: mfrRef || null,
          ibg: ibgProvider ? { provider: ibgProvider, policyNumber: ibgPolicy || null, termYears: Number(ibgTerm) || null } : null,
        }),
      })
      const out = await r.json()
      if (!r.ok) throw new Error((out.blockers || [out.error]).join(' · '))
      setShowIssue(false)
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function downloadCert() {
    if (!guarantee?.pdf_path) return
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(guarantee.pdf_path, 300)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  async function voidCert() {
    const reason = window.prompt('Reason for voiding this guarantee? (kept on record, PDF is not deleted)')
    if (!reason) return
    setBusy(true)
    const { error: e } = await supabase.from('guarantees')
      .update({ status: 'void', void_reason: reason, voided_at: new Date().toISOString() })
      .eq('id', guarantee.id)
    if (e) setError(e.message)
    await load(); setBusy(false)
  }

  async function transferCert() {
    const to = window.prompt('Transfer this guarantee to (new owner name):')
    if (!to) return
    setBusy(true)
    const { error: e } = await supabase.from('guarantees')
      .update({ transferred_to: to, transferred_at: new Date().toISOString() })
      .eq('id', guarantee.id)
    if (e) setError(e.message)
    await load(); setBusy(false)
  }

  const inputCls = 'rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-sm text-brand-white outline-none focus:border-brand-yellow'

  return (
    <div className="mt-6 rounded-xl border border-brand-yellow/30 bg-white/5 p-5">
      <h2 className="text-lg font-bold text-brand-white">Guarantee Certificate</h2>

      {error && (
        <p className="mt-3 rounded-lg bg-status-declined/15 px-3 py-2 text-sm font-medium text-status-declined">{error}</p>
      )}

      {/* Completion + payment capture */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-white/60">
          Practical completion date
          <input type="date" value={completion} onChange={(e) => setCompletion(e.target.value)} className={`mt-1 block w-full ${inputCls}`} />
        </label>
        <label className="text-sm text-white/60">
          Paid in full on
          <input type="date" value={payment} onChange={(e) => setPayment(e.target.value)} className={`mt-1 block w-full ${inputCls}`} />
        </label>
      </div>
      <button onClick={saveDates} disabled={busy} className="mt-3 rounded-lg border border-white/20 px-4 py-2 text-xs font-semibold text-brand-white disabled:opacity-40">
        Save dates
      </button>

      {/* Issued state */}
      {existingIssued ? (
        <div className="mt-5 rounded-xl border border-status-approved/40 bg-status-approved/10 p-4">
          <p className="text-sm font-semibold text-status-approved">
            Issued — {existingIssued.certificate_number}
          </p>
          <p className="mt-1 text-xs text-white/60">
            Commences {fmt(existingIssued.commencement_date)} · expires {fmt(existingIssued.expiry_date)} · value {existingIssued.guaranteed_value_ex_vat != null ? `£${existingIssued.guaranteed_value_ex_vat}` : '—'} ex VAT
            {existingIssued.transferred_to ? ` · transferred to ${existingIssued.transferred_to}` : ''}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={downloadCert} className="rounded-lg bg-brand-yellow px-4 py-2 text-xs font-bold text-brand-black">View certificate</button>
            {!existingIssued.transferred_to && (
              <button onClick={transferCert} disabled={busy} className="rounded-lg border border-white/20 px-4 py-2 text-xs font-semibold text-brand-white disabled:opacity-40">Transfer</button>
            )}
            <button onClick={voidCert} disabled={busy} className="rounded-lg border border-status-declined/40 px-4 py-2 text-xs font-semibold text-status-declined disabled:opacity-40">Void</button>
          </div>
        </div>
      ) : guarantee?.status === 'void' ? (
        <div className="mt-5 rounded-xl border border-status-declined/30 bg-status-declined/10 p-4 text-sm text-status-declined">
          Guarantee {guarantee.certificate_number} was voided — {guarantee.void_reason}
        </div>
      ) : gate.ok ? (
        <div className="mt-5">
          {!showIssue ? (
            <button onClick={() => setShowIssue(true)} className="w-full rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black">
              Issue guarantee certificate
            </button>
          ) : (
            <div className="rounded-xl border border-white/15 bg-neutral-900 p-4">
              <label className="flex items-center gap-2 text-sm text-brand-white">
                <input type="checkbox" checked={mfr} onChange={(e) => setMfr(e.target.checked)} className="h-4 w-4 accent-brand-yellow" />
                Valid manufacturer product guarantee registered (gives 20 years vs 10)
              </label>
              {mfr && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <input placeholder="Manufacturer / provider" value={mfrProvider} onChange={(e) => setMfrProvider(e.target.value)} className={inputCls} />
                  <input placeholder="Guarantee reference" value={mfrRef} onChange={(e) => setMfrRef(e.target.value)} className={inputCls} />
                </div>
              )}
              <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-white/40">Insurance-backed guarantee (optional)</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <input placeholder="IBG provider" value={ibgProvider} onChange={(e) => setIbgProvider(e.target.value)} className={inputCls} />
                <input placeholder="Policy no." value={ibgPolicy} onChange={(e) => setIbgPolicy(e.target.value)} className={inputCls} />
                <input placeholder="Term (yrs)" type="number" value={ibgTerm} onChange={(e) => setIbgTerm(e.target.value)} className={inputCls} />
              </div>
              <div className="mt-4 flex gap-3">
                <button onClick={() => setShowIssue(false)} disabled={busy} className="flex-1 rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white disabled:opacity-50">Cancel</button>
                <button onClick={issue} disabled={busy} className="flex-1 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-60">
                  {busy ? 'Issuing…' : 'Confirm & issue'}
                </button>
              </div>
              <p className="mt-2 text-center text-xs text-white/40">This creates a permanent, immutable certificate.</p>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-5 rounded-xl border border-status-pending/40 bg-status-pending/10 p-4">
          <p className="text-sm font-semibold text-status-pending">Can't issue yet — {gate.blockers.length} thing{gate.blockers.length === 1 ? '' : 's'} outstanding:</p>
          <ul className="mt-2 space-y-1 text-sm text-white/70">
            {gate.blockers.map((b, i) => <li key={i}>• {b}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}
