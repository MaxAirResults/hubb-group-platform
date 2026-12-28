import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { EMAIL_TEMPLATES, buildEmail } from '../../lib/emailTemplates'
import { buildWorksBooking } from '../../lib/bookingEmail'

const DOC_LABEL = { quote: 'Quote', report: 'Survey Report', scope: 'Scope of Works' }
const BOOKING_DEFAULTS = { startDate: '', startTime: '', durationDays: '', access: '', parking: '', contact: '', certLine: true }

// Office email composer — pick a template, review/edit, attach the job's PDFs,
// and send through the business Gmail. The "Booking confirmation (works)"
// template opens a small logistics panel and builds the standard HUBB works
// booking message (shared with the agent via src/lib/bookingEmail.js), dropping
// in the job's existing deposit pay link.
export default function EmailComposer({ job, quote, available = [], onClose, onSent }) {
  const [tpl, setTpl] = useState('')
  const [to, setTo] = useState(job.customer_email || '')
  const [cc, setCc] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [attach, setAttach] = useState({})
  const [bk, setBk] = useState(BOOKING_DEFAULTS)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  const depositLink = job.deposit_stripe_link || ''

  function buildBookingBody(opts) {
    return buildWorksBooking({
      job,
      quote: quote || {},
      link: depositLink || '[ DEPOSIT LINK — raise the deposit on this job first ]',
      opts: { ...opts, durationDays: opts.durationDays || undefined },
    })
  }

  function applyTemplate(key) {
    setTpl(key)
    if (!key) return
    if (key === 'booking') {
      setSubject(`Your works booking — HUBB Group Property Care${quote?.quote_number ? ` [${quote.quote_number}]` : ''}`)
      setBk(BOOKING_DEFAULTS)
      setBody(buildBookingBody(BOOKING_DEFAULTS))
      setAttach({})
      return
    }
    const t = buildEmail(key, { job, quote })
    setSubject(t.subject)
    setBody(t.body)
    const sel = {}
    ;(t.attach || []).forEach((a) => { if (available.includes(a)) sel[a] = true })
    setAttach(sel)
  }

  // Update one booking field and rebuild the message body from the template.
  function setBooking(patch) {
    const next = { ...bk, ...patch }
    setBk(next)
    setBody(buildBookingBody(next))
  }

  async function send() {
    if (!to.trim()) return setError('Add a recipient email.')
    if (!subject.trim() || !body.trim()) return setError('Subject and message are required.')
    setSending(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({
          to: to.trim(), cc: cc.trim() || undefined, subject, body, jobId: job.id,
          attach: Object.keys(attach).filter((k) => attach[k]),
        }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not send.')
      setSent(true)
      onSent?.()
      setTimeout(() => onClose?.(), 1200)
    } catch (e) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  const inputCls = 'w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-sm text-brand-white outline-none focus:border-brand-yellow'
  const smallCls = 'w-full rounded-lg border border-white/15 bg-neutral-900 px-2.5 py-1.5 text-sm text-brand-white outline-none focus:border-brand-yellow'

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/70 p-4 sm:items-center">
      <div className="w-full max-w-xl rounded-xl border border-white/15 bg-neutral-900 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-white">Email customer</h2>
          <button onClick={onClose} className="text-sm font-semibold text-white/50 hover:text-white">✕</button>
        </div>

        {sent ? (
          <p className="rounded-lg border border-status-approved/40 bg-status-approved/10 p-4 text-center text-sm font-medium text-status-approved">
            Sent ✓ — it's in your Gmail Sent, and replies will come back to your inbox.
          </p>
        ) : (
          <div className="space-y-3">
            <label className="block text-xs text-white/50">Template
              <select value={tpl} onChange={(e) => applyTemplate(e.target.value)} className={`mt-1 ${inputCls}`}>
                <option value="">— Choose a template —</option>
                {EMAIL_TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </label>

            {tpl === 'booking' && (
              <div className="rounded-lg border border-brand-yellow/30 bg-brand-yellow/5 p-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-brand-yellow/80">Booking details</p>
                {!depositLink && (
                  <p className="mb-2 rounded-md bg-status-pending/15 px-2.5 py-1.5 text-xs text-status-pending">
                    No deposit link on this job yet. Raise the deposit in “Works invoicing (Xero)” below first — otherwise the email goes without a working pay link.
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-white/50">Start date
                    <input type="date" value={bk.startDate} onChange={(e) => setBooking({ startDate: e.target.value })} className={`mt-1 ${smallCls}`} />
                  </label>
                  <label className="text-xs text-white/50">Start time
                    <input value={bk.startTime} onChange={(e) => setBooking({ startTime: e.target.value })} placeholder="e.g. 9am" className={`mt-1 ${smallCls}`} />
                  </label>
                  <label className="text-xs text-white/50">Duration (optional)
                    <input value={bk.durationDays} onChange={(e) => setBooking({ durationDays: e.target.value })} placeholder="e.g. 3 (working days)" className={`mt-1 ${smallCls}`} />
                  </label>
                  <label className="text-xs text-white/50">Parking
                    <input value={bk.parking} onChange={(e) => setBooking({ parking: e.target.value })} placeholder="one vehicle" className={`mt-1 ${smallCls}`} />
                  </label>
                  <label className="col-span-2 text-xs text-white/50">Access arrangement
                    <input value={bk.access} onChange={(e) => setBooking({ access: e.target.value })} placeholder="someone on site / keys / key safe code" className={`mt-1 ${smallCls}`} />
                  </label>
                  <label className="text-xs text-white/50">On-site contact
                    <input value={bk.contact} onChange={(e) => setBooking({ contact: e.target.value })} placeholder="Lewis" className={`mt-1 ${smallCls}`} />
                  </label>
                  <label className="flex items-center gap-1.5 self-end pb-1.5 text-sm text-white/80">
                    <input type="checkbox" checked={bk.certLine} onChange={(e) => setBooking({ certLine: e.target.checked })} className="h-4 w-4 accent-brand-yellow" />
                    Certification line
                  </label>
                </div>
                <p className="mt-2 text-[11px] text-white/40">Figures (works total, 20% deposit, balance) are pulled from the accepted quote automatically. Blank parking/contact use the usual defaults.</p>
              </div>
            )}

            <div className="flex gap-3">
              <label className="flex-1 text-xs text-white/50">To
                <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="customer@email.com" className={`mt-1 ${inputCls}`} />
              </label>
              <label className="flex-1 text-xs text-white/50">CC (optional)
                <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="insurer@…" className={`mt-1 ${inputCls}`} />
              </label>
            </div>

            <label className="block text-xs text-white/50">Subject
              <input value={subject} onChange={(e) => setSubject(e.target.value)} className={`mt-1 ${inputCls}`} />
            </label>

            <label className="block text-xs text-white/50">Message
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} className={`mt-1 ${inputCls} font-sans`} />
            </label>

            {available.length > 0 && (
              <div>
                <p className="mb-1 text-xs text-white/50">Attach:</p>
                <div className="flex flex-wrap gap-3">
                  {available.map((t) => (
                    <label key={t} className="flex items-center gap-1.5 text-sm text-white/80">
                      <input type="checkbox" checked={!!attach[t]} onChange={(e) => setAttach((a) => ({ ...a, [t]: e.target.checked }))} className="h-4 w-4 accent-brand-yellow" />
                      {DOC_LABEL[t] || t}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {error && <p className="rounded-lg bg-status-declined/15 px-3 py-2 text-sm text-status-declined">{error}</p>}

            <div className="flex gap-3 pt-1">
              <button onClick={onClose} disabled={sending} className="flex-1 rounded-xl border border-white/20 py-2.5 text-sm font-semibold text-brand-white disabled:opacity-50">Cancel</button>
              <button onClick={send} disabled={sending} className="flex-1 rounded-xl bg-brand-yellow py-2.5 text-sm font-bold text-brand-black disabled:opacity-60">
                {sending ? 'Sending…' : 'Send email'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
