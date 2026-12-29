import { admin } from './supabaseAdmin.js'
import { computeActions, ACTION_KINDS } from '../../../src/pc/lib/actionQueue.js'
import { draftCustomerMessage, draftReplyIfNeeded } from './aiDraft.js'
import { pushStaff } from './push.js'
import { fetchCustomerEmails } from './gmail.js'

const MAX_PER_RUN = 15 // cap AI drafts per run so the function never times out
const GHL_BASE = 'https://services.leadconnectorhq.com'
// Stage-guessed outbound chasers are OFF until the app is a reliable source of
// truth for each job's current stage. Until then the Brain only surfaces real,
// grounded inbound messages, so every queue item is trustworthy.
const CHASERS_ENABLED = false

function ghlHeaders() {
  return { Authorization: `Bearer ${process.env.GHL_PC_TOKEN}`, Version: '2021-04-15', Accept: 'application/json' }
}
function asDate(v) {
  if (!v) return null
  return /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(v)
}
// Latest conversation state for a GHL contact: who spoke last + unread count.
async function convSummary(contactId) {
  try {
    if (!process.env.GHL_PC_TOKEN) return null
    const r = await fetch(`${GHL_BASE}/conversations/search?locationId=${process.env.GHL_PC_LOCATION_ID}&contactId=${contactId}`, { headers: ghlHeaders() })
    if (!r.ok) return null
    const d = await r.json()
    const c = d?.conversations?.[0]
    if (!c) return null
    return { id: c.id, lastDate: asDate(c.lastMessageDate), lastDir: c.lastMessageDirection, unread: c.unreadCount || 0 }
  } catch { return null }
}
// The latest inbound message with text, plus the channel it arrived on.
function channelFromType(t) {
  const s = String(t || '').toUpperCase()
  if (s.includes('WHATSAPP')) return 'whatsapp'
  if (s.includes('SMS')) return 'sms'
  if (s.includes('EMAIL')) return 'email'
  return 'whatsapp' // GHL conversations are overwhelmingly WhatsApp/SMS; default to chat
}
async function lastInbound(convId) {
  try {
    const r = await fetch(`${GHL_BASE}/conversations/${convId}/messages?limit=15`, { headers: ghlHeaders() })
    if (!r.ok) return null
    const d = await r.json()
    const list = d?.messages?.messages || d?.messages || []
    const inbound = list.find((x) => x.direction === 'inbound' && (x.body || '').trim())
    if (!inbound) return null
    return { text: inbound.body, channel: channelFromType(inbound.messageType || inbound.type) }
  } catch { return null }
}

function buildQuotesByJob(quotes) {
  const rank = (q) => (q.customer_response === 'accepted' ? 5 : q.sent_to_customer_at ? 4 : q.approved_at ? 3 : q.submitted_for_approval_at ? 2 : 1)
  const better = (a, b) => {
    if (rank(a) !== rank(b)) return rank(a) > rank(b) ? a : b
    const at = Number(a.total_inc_vat) || 0, bt = Number(b.total_inc_vat) || 0
    if (at !== bt) return at > bt ? a : b
    return new Date(a.created_at) >= new Date(b.created_at) ? a : b
  }
  const map = {}
  for (const q of quotes || []) { const c = map[q.job_id]; map[q.job_id] = c ? better(c, q) : q }
  return map
}

// Run the scheduler once. Inbox-aware: before queuing an outbound chaser it checks
// the live GHL conversation; if the customer has messaged and the ball is in our
// court, it SUPPRESSES the chaser and queues a drafted REPLY instead. Replies are
// prioritised (and kept from the cap first). Idempotent per job+kind; replies only
// re-draft when a newer inbound message arrives.
export async function runBrain() {
  const sb = admin()
  const now = new Date().toISOString()

  await sb.from('brain_queue').update({ status: 'pending', updated_at: now }).eq('status', 'snoozed').lte('snooze_until', now)

  const [{ data: jobs }, { data: quotes }, { data: existing }] = await Promise.all([
    sb.from('survey_jobs').select('*'),
    sb.from('quotes').select('*'),
    sb.from('brain_queue').select('job_id, kind, status, source_ts'),
  ])
  const quotesByJob = buildQuotesByJob(quotes)
  const jobsById = Object.fromEntries((jobs || []).map((j) => [j.id, j]))
  const seenAny = new Set()
  const replyRows = []
  for (const e of existing || []) { seenAny.add(`${e.job_id}:${e.kind}`); if (e.kind === 'reply') replyRows.push(e) }

  // Conversation state for every job that has a GHL contact (WhatsApp/SMS).
  const convByJob = {}
  for (const j of jobs || []) { if (j.ghl_contact_id) convByJob[j.id] = await convSummary(j.ghl_contact_id) }
  const inCourt = (jobId) => { const c = convByJob[jobId]; return !!c && ((c.unread > 0) || c.lastDir === 'inbound') }

  // Gather reply candidates from BOTH channels, keyed by job; newest inbound wins.
  const cand = {}
  const addCand = (job, ts, payload) => {
    const prev = cand[job.id]
    if (!prev || (ts && (!prev.ts || ts.getTime() > prev.ts.getTime()))) cand[job.id] = { jobId: job.id, job, ts: ts || null, ...payload }
  }
  // WhatsApp/SMS via GHL
  for (const j of jobs || []) { if (inCourt(j.id)) addCand(j, convByJob[j.id]?.lastDate || null, { ghl: { convId: convByJob[j.id]?.id } }) }
  // Email via Gmail: match inbound to a customer's job by address.
  const emailToJob = {}
  for (const j of jobs || []) { const e = (j.customer_email || '').toLowerCase().trim(); if (e) emailToJob[e] = j }
  const inboundEmails = await fetchCustomerEmails(new Set(Object.keys(emailToJob)), { days: 10 })
  for (const em of inboundEmails) { const j = emailToJob[em.from]; if (j) addCand(j, em.date ? new Date(em.date) : null, { email: { text: em.text } }) }

  // Drop candidates we have already handled (a newer inbound re-opens them).
  const replies = Object.values(cand).filter((c) => !replyRows.some((r) => r.job_id === c.jobId && (
    r.status === 'pending' || r.status === 'snoozed' ||
    (r.source_ts && c.ts && new Date(r.source_ts).getTime() >= c.ts.getTime())
  )))
  const candJobs = new Set(Object.keys(cand))

  // Outbound actions that are due and not already surfaced. Whether each is
  // suppressed is decided AFTER we classify replies (a stale message must not
  // block the proper next action).
  const due = computeActions({ jobs: jobs || [], quotesByJob }, {})
  const outboundCand = due.filter((item) => !seenAny.has(`${item.jobId}:${item.kind}`))

  let created = 0, suppressed = 0, budget = MAX_PER_RUN
  const liveReplyJobs = new Set() // jobs with a genuine pending reply this run

  // 1) Process reply candidates first (relevance-aware classification).
  let i = 0
  for (; i < replies.length && budget > 0; i++) {
    const r = replies[i]
    budget--
    const srcTs = r.ts ? r.ts.toISOString() : null
    const inb = r.email ? { text: r.email.text, channel: 'email' } : (r.ghl?.convId ? await lastInbound(r.ghl.convId) : null)
    const chName = (c) => (c === 'email' ? 'email' : c.toUpperCase())
    if (!inb?.text) {
      await sb.from('brain_queue').insert({ job_id: r.jobId, kind: 'reply', mode: 'ai', status: 'dismissed', reason: 'Inbound had no text (media/activity)', source_ts: srcTs })
      continue
    }
    let cls = null
    try { cls = await draftReplyIfNeeded({ jobId: r.jobId, inbound: inb.text, channel: inb.channel, inboundDate: r.ts || null }) } catch { /* manual draft below */ }
    if (cls && !cls.needsReply) {
      // Not needed / overtaken by events — record so we never re-check, and do
      // NOT suppress this job's outbound action (it can proceed).
      await sb.from('brain_queue').insert({ job_id: r.jobId, kind: 'reply', mode: 'ai', status: 'dismissed', reason: 'No reply needed (acknowledged or overtaken by events)', inbound: inb.text, channel: inb.channel, source_ts: srcTs })
      continue
    }
    const row = {
      job_id: r.jobId, kind: 'reply', mode: 'ai', status: 'pending',
      reason: `Replied on ${chName(inb.channel)} — needs a response${cls ? '' : ' (open to draft)'}`,
      draft_to: r.job?.customer_email || null, inbound: inb.text, channel: inb.channel, source_ts: srcTs,
      draft_subject: cls?.subject || null, draft_body: cls?.body || null,
    }
    const { error } = await sb.from('brain_queue').insert(row)
    if (!error) { created++; liveReplyJobs.add(r.jobId) }
  }
  // Reply candidates not reached this run: suppress their outbound until classified.
  const unprocessedReplyJobs = new Set(replies.slice(i).map((r) => r.jobId))

  // 2) Outbound chasers — DISABLED for now (see CHASERS_ENABLED). The app's stage
  // data is not yet reliable enough to chase from, so we only surface grounded
  // inbound replies. Re-enable once stage is kept current in the app.
  if (CHASERS_ENABLED) {
    for (const item of outboundCand) {
      if (budget <= 0) break
      if (liveReplyJobs.has(item.jobId) || unprocessedReplyJobs.has(item.jobId)) { suppressed++; continue }
      const meta = ACTION_KINDS[item.kind] || {}
      const mode = meta.mode || 'ai'
      const row = { job_id: item.jobId, kind: item.kind, mode, status: 'pending', reason: item.label, draft_to: item.job?.customer_email || null, draft_attach: meta.suggest || [] }
      if (mode === 'ai') {
        try { const d = await draftCustomerMessage({ jobId: item.jobId, kind: item.kind }); row.draft_subject = d.subject; row.draft_body = d.body }
        catch { row.reason = `${item.label} (auto-draft failed — open to draft)` }
      }
      const { error } = await sb.from('brain_queue').insert(row)
      if (!error) { created++; budget-- }
    }
  }

  if (created > 0) {
    const replyCount = liveReplyJobs.size
    const msg = replyCount > 0
      ? `${created} item${created === 1 ? '' : 's'} ready (${replyCount} customer repl${replyCount === 1 ? 'y' : 'ies'} to answer)`
      : `${created} item${created === 1 ? '' : 's'} ready for your approval`
    const { data: staff } = await sb.from('pc_profiles').select('id').in('role', ['admin', 'owner', 'manager']).not('active', 'is', false)
    if (staff?.length) await sb.from('notifications').insert(staff.map((s) => ({ user_id: s.id, type: 'brain', message: `🧠 ${msg}` })))
    await pushStaff({ title: 'HUBB Brain', body: msg, url: '/office/surveys/queue' })
  }

  return { due: due.length, created, suppressed, replies: replies.length }
}
