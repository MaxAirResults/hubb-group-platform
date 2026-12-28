import { useMemo, useState } from 'react'
import { useOutletContext, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { ACTION_KINDS } from '../../lib/actionQueue'
import { pipelineStage, PIPELINE_LABEL } from '../../lib/pipeline'
import { setJobStage } from '../../lib/setStage'

const DOC_LABEL = { quote: 'Quote', report: 'Survey Report', scope: 'Scope of Works' }

// The Brain's approval queue. The scheduler pre-drafts what each job needs next
// and queues it here (shared across the team). The office reviews and one-tap
// sends, or snoozes / dismisses. Nothing goes to a customer without approval.
export default function ActionQueue() {
  const { jobs = [], brainQueue = [], reload } = useOutletContext()
  const navigate = useNavigate()
  const [active, setActive] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [checking, setChecking] = useState(false)
  const [toast, setToast] = useState('')

  const jobsById = useMemo(() => Object.fromEntries(jobs.map((j) => [j.id, j])), [jobs])
  // Customer replies to the top, then everything else newest-first.
  const sorted = useMemo(
    () => [...brainQueue].sort((a, b) => (a.kind === 'reply' ? 0 : 1) - (b.kind === 'reply' ? 0 : 1)),
    [brainQueue],
  )
  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 4000) }

  async function patchItem(id, patch) {
    const { data: { session } } = await supabase.auth.getSession()
    await supabase.from('brain_queue').update({ ...patch, updated_at: new Date().toISOString(), acted_by: session?.user?.id || null }).eq('id', id)
    reload?.()
  }
  const dismiss = (item) => patchItem(item.id, { status: 'dismissed' })
  const snooze = (item, days) => patchItem(item.id, { status: 'snoozed', snooze_until: new Date(Date.now() + days * 86400000).toISOString() })

  async function markNotProceeding(item) {
    const name = jobsById[item.job_id]?.customer_name || 'this contact'
    if (!window.confirm(`Mark ${name} as not proceeding (Declined / Lost)? The Brain will stop chasing them.`)) return
    await setJobStage(jobsById[item.job_id] || { id: item.job_id }, 'lost')
    await patchItem(item.id, { status: 'dismissed' })
    flash(`${name} marked not proceeding — the Brain will leave them be.`)
  }

  async function checkNow() {
    setChecking(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/cron-brain', { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token || ''}` } })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not run.')
      flash(j.created > 0 ? `Prepared ${j.created} new item${j.created === 1 ? '' : 's'}.` : 'Nothing new to prepare right now.')
      reload?.()
    } catch (e) { flash(`⚠ ${e.message}`) } finally { setChecking(false) }
  }

  async function runEndpoint(item) {
    const meta = ACTION_KINDS[item.kind] || {}
    if (!meta.endpoint) return
    setBusyId(item.id)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch(meta.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({ jobId: item.job_id }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not complete.')
      await patchItem(item.id, { status: 'sent', sent_at: new Date().toISOString() })
      flash(`Sent ✓ — ${jobsById[item.job_id]?.customer_name || 'customer'} emailed.`)
    } catch (e) { flash(`⚠ ${e.message}`) } finally { setBusyId(null) }
  }

  const card = 'rounded-xl border border-white/10 bg-neutral-900 p-4'

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-brand-white">Action Queue</h1>
          <p className="mt-1 text-sm text-white/50">The next step for every job, drafted and waiting for your approval. Nothing sends without you.</p>
        </div>
        <button onClick={checkNow} disabled={checking} className="shrink-0 rounded-lg border border-white/20 px-3 py-2 text-sm font-semibold text-brand-white hover:bg-white/5 disabled:opacity-50">
          {checking ? 'Checking…' : '↻ Check now'}
        </button>
      </div>

      {toast && <div className="rounded-lg border border-brand-yellow/40 bg-brand-yellow/10 px-4 py-2.5 text-sm font-medium text-brand-yellow">{toast}</div>}

      {brainQueue.length === 0 ? (
        <div className={`${card} text-center`}>
          <p className="text-sm text-white/60">Nothing waiting for approval. The Brain checks a few times a day — or tap “Check now”. 🎉</p>
        </div>
      ) : (
        <div className="space-y-3">
          {sorted.map((item) => {
            const job = jobsById[item.job_id] || {}
            const meta = ACTION_KINDS[item.kind] || {}
            const stage = PIPELINE_LABEL[pipelineStage(job)] || ''
            const itemChat = item.channel === 'whatsapp' || item.channel === 'sms'
            const chLabel = item.channel === 'sms' ? 'SMS' : 'WhatsApp'
            return (
              <div key={item.id} className={card}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button onClick={() => navigate(`/office/surveys/job/${item.job_id}`)} className="truncate text-base font-bold text-brand-white hover:text-brand-yellow">
                      {job.customer_name || 'Unnamed customer'}
                    </button>
                    <p className="truncate text-xs text-white/50">{job.property_address || '—'}</p>
                  </div>
                  {stage && <span className="shrink-0 rounded-full border border-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white/60">{stage}</span>}
                </div>

                <p className="mt-2 text-sm font-medium text-brand-white">{item.reason || meta.label || item.kind}</p>
                {item.inbound && (
                  <p className="mt-1 rounded-lg bg-white/5 px-3 py-2 text-xs italic text-white/60">“{item.inbound.slice(0, 180)}”</p>
                )}
                {item.mode === 'ai' && item.draft_body && (
                  <p className="mt-2 line-clamp-2 text-sm text-white/55">{item.draft_body.replace(/\n+/g, ' ').slice(0, 160)}…</p>
                )}
                {item.reasoning && <p className="mt-1 text-xs text-white/45">🤔 {item.reasoning}</p>}
                {job.brain_context && <p className="mt-1 text-xs text-white/40">🧷 {job.brain_context}</p>}
                {item.note && <p className="mt-1 text-xs text-brand-yellow/80">📝 {item.note}</p>}
                {item.mode !== 'task' && !itemChat && !job.customer_email && (
                  <p className="mt-1 text-xs text-status-declined">No customer email on this job — add one first.</p>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  {item.mode === 'task' ? (
                    <button onClick={() => navigate(`/office/surveys/job/${item.job_id}`)} className="rounded-lg bg-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-black">{meta.cta || 'Open job'}</button>
                  ) : item.mode === 'endpoint' ? (
                    <button onClick={() => runEndpoint(item)} disabled={busyId === item.id || !job.customer_email} className="rounded-lg bg-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-black disabled:opacity-50">
                      {busyId === item.id ? 'Sending…' : (meta.cta || 'Send')}
                    </button>
                  ) : (
                    <button onClick={() => setActive(item)} disabled={!itemChat && !job.customer_email} className="rounded-lg bg-brand-yellow px-3 py-1.5 text-sm font-bold text-brand-black disabled:opacity-50">
                      {item.kind === 'reply' ? (itemChat ? `💬 Review & reply (${chLabel})` : '✉️ Review & reply') : '✨ Review & send'}
                    </button>
                  )}
                  <button onClick={() => snooze(item, 3)} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm font-semibold text-white/70 hover:bg-white/5">Snooze 3d</button>
                  <button onClick={() => dismiss(item)} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm font-semibold text-white/50 hover:bg-white/5">Dismiss</button>
                  <button onClick={() => markNotProceeding(item)} className="rounded-lg border border-status-declined/30 px-3 py-1.5 text-sm font-semibold text-status-declined/80 hover:bg-status-declined/10">Won't proceed</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {active && (
        <ReviewModal
          item={active}
          job={jobsById[active.job_id] || {}}
          onClose={() => setActive(null)}
          onSent={() => {
            patchItem(active.id, { status: 'sent', sent_at: new Date().toISOString() })
            flash(`Sent ✓ — ${jobsById[active.job_id]?.customer_name || 'customer'} emailed.`)
            setActive(null)
          }}
        />
      )}
    </div>
  )
}

// Review the pre-drafted message, edit, re-draft, and send.
function ReviewModal({ item, job, onClose, onSent }) {
  const isChat = item.channel === 'whatsapp' || item.channel === 'sms'
  const channelLabel = item.channel === 'sms' ? 'SMS' : 'WhatsApp'
  const [subject, setSubject] = useState(item.draft_subject || '')
  const [body, setBody] = useState(item.draft_body || '')
  const [to, setTo] = useState(item.draft_to || job.customer_email || '')
  const [cc, setCc] = useState(item.draft_cc || '')
  const [attach, setAttach] = useState(() => {
    const s = {}
    ;(Array.isArray(item.draft_attach) ? item.draft_attach : []).forEach((k) => { s[k] = true })
    return s
  })
  const [note, setNote] = useState(item.note || '')
  const [ctx, setCtx] = useState(job.brain_context || '')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [noteSaved, setNoteSaved] = useState(false)
  const [ctxSaved, setCtxSaved] = useState(false)

  async function saveNote() {
    await supabase.from('brain_queue').update({ note: note || null, updated_at: new Date().toISOString() }).eq('id', item.id)
    setNoteSaved(true); setTimeout(() => setNoteSaved(false), 1500)
  }
  async function saveCtx() {
    if (!job.id) return
    await supabase.from('survey_jobs').update({ brain_context: ctx || null, updated_at: new Date().toISOString() }).eq('id', job.id)
    setCtxSaved(true); setTimeout(() => setCtxSaved(false), 1500)
  }

  async function redraft() {
    setDrafting(true); setError('')
    try {
      await saveNote(); await saveCtx()
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/ai-draft-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({ jobId: item.job_id, kind: item.kind, notes: note || undefined, inbound: item.inbound || undefined, channel: item.channel || undefined }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not draft.')
      setSubject(j.subject || ''); setBody(j.body)
    } catch (e) { setError(e.message) } finally { setDrafting(false) }
  }

  async function send() {
    if (!body.trim()) return setError('The message is empty.')
    if (!isChat && !to.trim()) return setError('Add a recipient email.')
    if (!isChat && !subject.trim()) return setError('Add a subject.')
    setSending(true); setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }
      const r = isChat
        ? await fetch('/api/pc/send-whatsapp', { method: 'POST', headers, body: JSON.stringify({ jobId: item.job_id, message: body, channel: item.channel }) })
        : await fetch('/api/pc/send-email', { method: 'POST', headers, body: JSON.stringify({ to: to.trim(), cc: cc.trim() || undefined, subject, body, jobId: item.job_id, attach: Object.keys(attach).filter((k) => attach[k]) }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not send.')
      onSent()
    } catch (e) { setError(e.message); setSending(false) }
  }

  const inputCls = 'w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-sm text-brand-white outline-none focus:border-brand-yellow'

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/70 p-4 sm:items-center">
      <div className="w-full max-w-xl rounded-xl border border-white/15 bg-neutral-900 p-5">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-white">
            {isChat ? `💬 ${channelLabel} reply to ` : '✉️ Email to '}{job.customer_name || 'customer'}
          </h2>
          <button onClick={onClose} className="text-sm font-semibold text-white/50 hover:text-white">✕</button>
        </div>
        <p className="mb-3 text-xs text-white/40">{item.reason}. Edit anything before sending.</p>

        {item.inbound && (
          <div className="mb-3 rounded-lg border border-white/10 bg-white/5 px-3 py-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-white/40">They said ({channelLabel})</p>
            <p className="mt-0.5 text-sm italic text-white/70">“{item.inbound}”</p>
          </div>
        )}

        <div className="space-y-3">
          {!isChat && (
            <>
              <div className="flex gap-3">
                <label className="flex-1 text-xs text-white/50">To
                  <input value={to} onChange={(e) => setTo(e.target.value)} className={`mt-1 ${inputCls}`} />
                </label>
                <label className="flex-1 text-xs text-white/50">CC (optional)
                  <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="insurer@…" className={`mt-1 ${inputCls}`} />
                </label>
              </div>
              <label className="block text-xs text-white/50">Subject
                <input value={subject} onChange={(e) => setSubject(e.target.value)} className={`mt-1 ${inputCls}`} />
              </label>
            </>
          )}
          <label className="block text-xs text-white/50">{isChat ? `${channelLabel} message` : 'Message'}
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={isChat ? 6 : 12} className={`mt-1 ${inputCls} font-sans`} />
          </label>

          {!isChat && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs text-white/50">Attach:</p>
              {['report', 'quote'].map((t) => (
                <label key={t} className="flex items-center gap-1.5 text-sm text-white/80">
                  <input type="checkbox" checked={!!attach[t]} onChange={(e) => setAttach((a) => ({ ...a, [t]: e.target.checked }))} className="h-4 w-4 accent-brand-yellow" />
                  {DOC_LABEL[t]}
                </label>
              ))}
              <span className="text-[11px] text-white/35">(skipped if not generated)</span>
            </div>
          )}

          <div>
            <label className="block text-xs text-white/50">Change the objective / add instructions (the AI uses this, and it's saved on the item)</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="e.g. tell them we can't start until next month, or push for a decision, or this is for the insurer…" className={`mt-1 ${inputCls}`} />
            <div className="mt-2 flex items-center gap-2">
              <button onClick={redraft} disabled={drafting} className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold text-brand-white hover:bg-white/15 disabled:opacity-50">{drafting ? 'Re-drafting…' : '↻ Re-draft with this'}</button>
              <button onClick={saveNote} className="rounded-lg border border-white/20 px-3 py-1.5 text-sm font-semibold text-white/70 hover:bg-white/5">Save note</button>
              {noteSaved && <span className="text-xs text-status-approved">Saved ✓</span>}
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/5 p-3">
            <label className="block text-xs text-white/50">🧷 About this contact — standing notes the Brain always uses (e.g. "landlord, unlikely to proceed", "insurance job, route via insurer", "prefers a call")</label>
            <textarea value={ctx} onChange={(e) => setCtx(e.target.value)} rows={2} placeholder="Tell the Brain who this contact is and how to handle them…" className={`mt-1 ${inputCls}`} />
            <div className="mt-2 flex items-center gap-2">
              <button onClick={saveCtx} className="rounded-lg border border-white/20 px-3 py-1.5 text-sm font-semibold text-white/70 hover:bg-white/5">Save contact notes</button>
              {ctxSaved && <span className="text-xs text-status-approved">Saved ✓</span>}
            </div>
          </div>

          {error && <p className="rounded-lg bg-status-declined/15 px-3 py-2 text-sm text-status-declined">{error}</p>}

          <div className="flex gap-3 pt-1">
            <button onClick={onClose} disabled={sending} className="flex-1 rounded-xl border border-white/20 py-2.5 text-sm font-semibold text-brand-white disabled:opacity-50">Cancel</button>
            <button onClick={send} disabled={sending} className="flex-1 rounded-xl bg-brand-yellow py-2.5 text-sm font-bold text-brand-black disabled:opacity-60">{sending ? 'Sending…' : (isChat ? `Approve & send on ${channelLabel}` : 'Approve & send')}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
