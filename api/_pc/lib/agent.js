import Anthropic from '@anthropic-ai/sdk'
import { admin } from './supabaseAdmin.js'
import { PIPELINE } from '../../../src/pc/lib/pipeline.js'
import { fetchCustomerEmails } from './gmail.js'
import { syncJobOpportunity } from './opportunity.js'

// The agentic Brain. For one job it gathers the real evidence (the conversation
// is the ground truth; the app record may be stale), reasons about the TRUE
// state, proposes safe corrections + a grounded next message, and flags money
// conflicts for a human. It never contradicts a customer about money.

const GHL_BASE = 'https://services.leadconnectorhq.com'
const STAGE_KEYS = PIPELINE.map((s) => s.key)

function ghlHeaders() { return { Authorization: `Bearer ${process.env.GHL_PC_TOKEN}`, Version: '2021-04-15', Accept: 'application/json' } }
function asDate(v) { if (!v) return null; return /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(v) }
function fmtDate(d) { return d ? `${new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '' }
const chFromType = (t) => { const s = String(t || '').toUpperCase(); if (s.includes('WHATSAPP')) return 'WhatsApp'; if (s.includes('SMS')) return 'SMS'; if (s.includes('EMAIL')) return 'Email'; if (s.includes('CALL')) return 'Call'; return 'Note' }

async function convThread(contactId) {
  try {
    const s = await (await fetch(`${GHL_BASE}/conversations/search?locationId=${process.env.GHL_PC_LOCATION_ID}&contactId=${contactId}`, { headers: ghlHeaders() })).json()
    const c = s?.conversations?.[0]; if (!c) return { thread: [], convId: null, lastInboundTs: null }
    const m = await (await fetch(`${GHL_BASE}/conversations/${c.id}/messages?limit=20`, { headers: ghlHeaders() })).json()
    const list = (m?.messages?.messages || m?.messages || []).map((x) => ({ dir: x.direction, channel: chFromType(x.messageType || x.type), body: (x.body || '').trim(), date: asDate(x.dateAdded) })).filter((x) => x.body)
    const lastInbound = list.find((x) => x.dir === 'inbound')
    return { thread: list, convId: c.id, lastInboundTs: lastInbound?.date || null, lastInboundChannel: (lastInbound?.channel || '').toLowerCase() }
  } catch { return { thread: [], convId: null, lastInboundTs: null } }
}

export async function gatherEvidence(job) {
  const sb = admin()
  const [{ data: survey }, { data: quotes }, docsList] = await Promise.all([
    sb.from('survey_data').select('completed_at, summary_findings, damp_type, primary_cause').eq('job_id', job.id).maybeSingle(),
    sb.from('quotes').select('quote_number, total_inc_vat, sent_to_customer_at, customer_response, created_at').eq('job_id', job.id).order('created_at', { ascending: false }),
    sb.storage.from('survey-files').list(`${job.id}/documents`).then((r) => r.data || []).catch(() => []),
  ])
  const hasReport = docsList.some((f) => f.name.startsWith('report-'))
  const conv = job.ghl_contact_id ? await convThread(job.ghl_contact_id) : { thread: [], lastInboundTs: null }
  const email = (job.customer_email || '').toLowerCase().trim()
  let emails = []
  if (email) { try { emails = await fetchCustomerEmails(new Set([email]), { days: 21 }) } catch { /* ignore */ } }
  return { job, survey, quotes: quotes || [], hasReport, conv, emails }
}

export async function reasonAboutJob(ev) {
  const { job, survey, quotes, hasReport, conv, emails } = ev
  const q = quotes[0] || {}
  const sys = [
    `Customer: ${job.customer_name || '?'}`,
    `Property: ${job.property_address || '?'} ${job.property_postcode || ''}`,
    `Pipeline stage (system): ${job.pipeline_stage || '(not set)'} / legacy status: ${job.status || ''}`,
    `Survey booked for: ${job.survey_date || '(none)'}`,
    `Survey completed: ${survey?.completed_at ? fmtDate(survey.completed_at) : 'NO'}`,
    `Report PDF generated: ${hasReport ? 'yes' : 'no'}`,
    `Survey fee paid (system): ${job.survey_fee_paid_at ? 'yes ' + fmtDate(job.survey_fee_paid_at) : 'NOT RECORDED'}`,
    quotes.length ? `Quote: ${q.quote_number} total ${q.total_inc_vat ? '£' + q.total_inc_vat : '?'} sent:${q.sent_to_customer_at ? fmtDate(q.sent_to_customer_at) : 'no'} response:${q.customer_response || 'none'}` : 'Quote: none raised',
    `Works payment received (system): ${job.payment_received_at ? 'yes' : 'no'}`,
    job.brain_context ? `Office notes about this contact: ${job.brain_context}` : '',
  ].filter(Boolean).join('\n')

  const convText = conv.thread.length
    ? conv.thread.slice().reverse().map((m) => `[${fmtDate(m.date)}] ${m.dir === 'inbound' ? 'CUSTOMER' : 'US'} (${m.channel}): ${m.body.slice(0, 400)}`).join('\n')
    : '(no WhatsApp/SMS conversation on record)'
  const emailText = emails.length
    ? emails.map((e) => `[${fmtDate(e.date)}] CUSTOMER (Email): ${(e.text || '').slice(0, 400)}`).join('\n')
    : '(no recent inbound emails)'

  const prompt = `You are the operations brain for HUBB Group Property Care, a UK damp, mould, fire and flood restoration firm. You are responsible for one job. Reason from the EVIDENCE. The CONVERSATION is the ground truth of what has actually happened. The SYSTEM RECORD may be out of date, so never trust it over the conversation.

=== SYSTEM RECORD (what our app shows now, may be STALE) ===
${sys}

=== CONVERSATION (ground truth) ===
WhatsApp/SMS:
${convText}

Recent inbound email:
${emailText}

=== DECIDE ===
1) true_stage: the stage this job is REALLY at, from: ${STAGE_KEYS.join(', ')}.
2) corrections: where the system record is wrong versus the evidence. Set is_money true for anything about payment or money (we will ask a human to verify those and auto-fix only the non-money ones).
3) message_needed: is a REPLY to the customer genuinely needed RIGHT NOW? Set true ONLY when the ball is in OUR court: the customer has an unanswered message, a question we have not answered, a correction they gave us, or something we promised and have not delivered. Set it FALSE for proactive chasing: do NOT draft a message just because a quote or payment is quiet on the customer's side, and do NOT chase them. If it has been overtaken by events, false.
   CRITICAL: never contradict the customer about money. If they say they have paid but our record shows unpaid, do NOT tell them they still owe it. Thank them, say we will confirm it has landed, and raise a money flag.
   If a message is needed, write it in HUBB style: direct, human, formal, British English, concise, no em dashes, no exclamation marks. Use the channel they last used. WhatsApp/SMS: open "Hi <first name>," no sign-off. Email: "Dear <first name>," and end "Kind regards,". Set channel accordingly (whatsapp, sms or email); if no message, channel empty.
4) flags: anything a human must check (money conflicts, wrong contact details they gave, missing info, anything odd).
Give a one line summary.`

  const schema = {
    type: 'object', additionalProperties: false,
    properties: {
      true_stage: { type: 'string', enum: STAGE_KEYS },
      stage_reasoning: { type: 'string' },
      corrections: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { field: { type: 'string' }, observed: { type: 'string' }, reason: { type: 'string' }, is_money: { type: 'boolean' } }, required: ['field', 'observed', 'reason', 'is_money'] } },
      message_needed: { type: 'boolean' },
      channel: { type: 'string', enum: ['whatsapp', 'sms', 'email', ''] },
      subject: { type: 'string' },
      body: { type: 'string' },
      message_reasoning: { type: 'string' },
      flags: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { issue: { type: 'string' }, detail: { type: 'string' } }, required: ['issue', 'detail'] } },
      summary: { type: 'string' },
    },
    required: ['true_stage', 'stage_reasoning', 'corrections', 'message_needed', 'channel', 'subject', 'body', 'message_reasoning', 'flags', 'summary'],
  }

  const client = new Anthropic({ maxRetries: 4 })
  const msg = await client.messages.create({ model: 'claude-opus-5', max_tokens: 2500, output_config: { effort: 'medium', format: { type: 'json_schema', schema } }, messages: [{ role: 'user', content: prompt }] })
  const tb = (msg.content || []).find((b) => b.type === 'text'); if (!tb) throw new Error('no agent output')
  const clean = (s) => String(s || '').replace(/\s*[—–]\s*/g, ', ')
  const p = JSON.parse(tb.text)
  p.subject = clean(p.subject); p.body = clean(p.body)
  p._lastInboundTs = conv.lastInboundTs
  return p
}

import { pushStaff } from './push.js'

// Stages safe to auto-correct (no money/completion implication). Money stages
// (survey_paid, report_sent, paid, works_complete) are only flagged for a human.
const SAFE_AUTO_STAGES = new Set(['booked', 'surveyed', 'quote_requested', 'quote_sent', 'accepted', 'works_booked', 'works_in_progress', 'lost'])

// Apply one job's agent result: auto-correct a safe stage, queue a drafted
// message for approval, and raise a "needs checking" flag for money/conflicts.
export async function applyAgentResult(job, r) {
  const sb = admin()
  const now = new Date().toISOString()
  let messageQueued = false, flagQueued = false, stageFixed = false

  // Existing queue rows (for dedup).
  const { data: rows } = await sb.from('brain_queue').select('kind, status, source_ts').eq('job_id', job.id)
  const hasPending = (kind) => (rows || []).some((x) => x.kind === kind && (x.status === 'pending' || x.status === 'snoozed'))
  const lastTs = r._lastInboundTs ? new Date(r._lastInboundTs) : null
  const replyHandled = (rows || []).some((x) => x.kind === 'reply' && ((x.status === 'pending' || x.status === 'snoozed') || (x.source_ts && lastTs && new Date(x.source_ts).getTime() >= lastTs.getTime())))

  // 1) Auto-correct a safe stage.
  if (r.true_stage && r.true_stage !== job.pipeline_stage && SAFE_AUTO_STAGES.has(r.true_stage)) {
    await sb.from('survey_jobs').update({ pipeline_stage: r.true_stage, updated_at: now }).eq('id', job.id)
    await syncJobOpportunity({ ...job, pipeline_stage: r.true_stage }, r.true_stage)
    await sb.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'agent_stage_corrected', detail: `Stage set to ${r.true_stage} (was ${job.pipeline_stage || 'unset'}): ${String(r.stage_reasoning || '').slice(0, 180)}` })
    stageFixed = true
  }

  // 2) Flags — kept OUT of the daily queue (Max: "live customer replies only").
  // Money and data issues are handled by the one-time reconciliation, not here.
  // (Agent flags are still returned for that process.)
  const QUEUE_FLAGS = false
  if (QUEUE_FLAGS) {
    const moneyCorrections = (r.corrections || []).filter((c) => c.is_money)
    const allFlags = [...(r.flags || []).map((f) => `${f.issue}: ${f.detail}`), ...moneyCorrections.map((c) => `${c.field}: ${c.observed}`)]
    if (allFlags.length && !hasPending('verify')) {
      await sb.from('brain_queue').insert({ job_id: job.id, kind: 'verify', mode: 'task', status: 'pending', reason: `Needs checking: ${r.summary || allFlags[0]}`, reasoning: allFlags.join(' | ') })
      flagQueued = true
    }
  }

  // 3) A drafted message for approval.
  if (r.message_needed && r.body?.trim() && !replyHandled) {
    const channel = r.channel || r._lastInboundChannel || 'email'
    await sb.from('brain_queue').insert({
      job_id: job.id, kind: 'reply', mode: 'ai', status: 'pending', channel,
      reason: `Reply on ${channel === 'email' ? 'email' : channel.toUpperCase()}`,
      draft_to: job.customer_email || null, draft_subject: r.subject || null, draft_body: r.body,
      reasoning: r.message_reasoning || r.summary || null,
      source_ts: r._lastInboundTs || now,
    })
    messageQueued = true
  }

  await sb.from('survey_jobs').update({ last_agent_run_at: now }).eq('id', job.id)
  return { messageQueued, flagQueued, stageFixed }
}

// Run the agent over a batch of open jobs (least-recently-reasoned first), so it
// cycles through all of them a few at a time without ever timing out.
export async function runAgent({ limit = 7 } = {}) {
  const sb = admin()
  const { data: jobs } = await sb.from('survey_jobs')
    .select('*').neq('status', 'cancelled')
    .order('last_agent_run_at', { ascending: true, nullsFirst: true })
    .limit(limit)

  let processed = 0, messages = 0, flags = 0, stageFixes = 0
  for (const job of jobs || []) {
    try {
      const ev = await gatherEvidence(job)
      const r = await reasonAboutJob(ev)
      const res = await applyAgentResult(job, r)
      processed++
      if (res.messageQueued) messages++
      if (res.flagQueued) flags++
      if (res.stageFixed) stageFixes++
    } catch (e) {
      // Never get stuck on one job: stamp it so the batch moves on.
      await sb.from('survey_jobs').update({ last_agent_run_at: new Date().toISOString() }).eq('id', job.id)
    }
  }

  if (messages + flags > 0) {
    const msg = `${messages} repl${messages === 1 ? 'y' : 'ies'} to approve${flags ? `, ${flags} to check` : ''}`
    const { data: staff } = await sb.from('pc_profiles').select('id').in('role', ['admin', 'owner', 'manager']).not('active', 'is', false)
    if (staff?.length) await sb.from('notifications').insert(staff.map((s) => ({ user_id: s.id, type: 'brain', message: `🧠 ${msg}` })))
    await pushStaff({ title: 'HUBB Brain', body: msg, url: '/office/surveys/queue' })
  }
  return { processed, messages, flags, stageFixes }
}
