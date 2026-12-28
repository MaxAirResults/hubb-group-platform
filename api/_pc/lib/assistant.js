// Max's assistant: the conversational loop behind WhatsApp and the web chat.
//
// What makes it fast and consistent (vs. the old stateless loop):
//  - MEMORY: the full message history (incl. every tool call + result) is
//    persisted per session, so it remembers what it looked up and offered.
//    Append-only within a session (thinking blocks are bound to their exact
//    prefix); long/stale histories are summarised into a fresh session.
//  - ONE PENDING ACTION: anything outbound or money-related is never run by
//    the model directly. The tool call is held as session.pending_action and
//    the model asks Max; "yes" executes exactly that stored call. Hard gate,
//    not a prompt instruction.
//  - FAST PATHS: the common queue commands and yes/no answers are handled
//    without the model at all (sub-second).
//  - SPEED: cached system prompt + fixed tool list, low effort, parallel tool
//    execution, and a "one moment" nudge if a turn runs long.
import Anthropic from '@anthropic-ai/sdk'
import crypto from 'node:crypto'
import { TOOLS, exec as realExec, describeAction as realDescribe } from './commands.js'
import { coreFacts } from './knowledge.js'
import { agentRules, directiveIndex } from './directives.js'
import { dbStore } from './session.js'

export const MODEL = process.env.AGENT_MODEL || 'claude-opus-5-5'
const EFFORT = process.env.AGENT_EFFORT || 'low'
const MAX_ITER = 8
const PENDING_TTL_MS = 30 * 60 * 1000       // a proposed action expires after 30 min
const SESSION_IDLE_MS = 12 * 3600 * 1000    // start afresh (with a summary) after 12h quiet
const MAX_HISTORY = 60                      // messages[] entries before we summarise
const SLOW_AFTER_MS = 6000

// Tools that go OUT to a customer or touch money. Held for confirmation.
export const CONFIRM_TOOLS = new Set([
  'send_queued_replies', 'message_customer', 'send_payment_link', 'request_survey_payment',
  'raise_invoice', 'raise_custom_invoice', 'send_quote', 'send_booking_confirmation',
])

const CONTROL_TOOLS = [
  { name: 'confirm_pending', description: 'Run the ONE action currently held for Max\'s confirmation (shown in the context note on his message). Call this when Max has clearly said yes / go ahead / send it to that action. Never call it when nothing is pending.', input_schema: { type: 'object', properties: {}, required: [] } },
  { name: 'cancel_pending', description: 'Drop the action currently held for confirmation because Max said no, changed his mind, or asked for something different instead.', input_schema: { type: 'object', properties: {}, required: [] } },
]
// Frozen for the life of the process: the tool list is part of the cached
// prefix and of what thinking blocks are bound to, so it must not vary.
export const ALL_TOOLS = Object.freeze([...TOOLS, ...CONTROL_TOOLS])

const YES = /^(y|yes|yep|yeah|yea|ya|ok|okay|go|go ahead|do it|send|send it|send them|confirm|confirmed|approve|approved|sure|please|please do|fine|yes please|go for it|that's fine|thats fine|correct)\b[.! ]*$/i
const NO = /^(n|no|nope|nah|cancel|don'?t|do not|stop|leave it|hold off|not now|no thanks|scrap that|forget it)\b[.! ]*$/i

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16)
const nowStamp = () => new Date().toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

function buildSystem({ rules, playbookIndex, facts }) {
  return `You are Max's personal assistant for HUBB Group Property Care (a UK damp, mould, fire and flood firm). Max runs the business by messaging you (WhatsApp or the web chat, same conversation) and you handle everything inside the system for him: answering questions about any customer or job, sending customer messages, raising and sending invoices, updating records.

You have a memory of this conversation, including the results of tools you already ran. Use it: never re-ask for something Max already told you, and never re-look-up something you fetched a moment ago unless it may have changed. A short reply from Max is usually an answer to the last thing you asked.

Use your tools to look up real data before answering (never say you do not know something you could look up). search_inbox searches the Gmail inbox for emails, supplier invoices, anything sent by email. knowledge_lookup is the source for how HUBB works (prices, guarantees, services, areas, policies); use it rather than guessing.
${rules ? `\nMAX'S STANDING INSTRUCTIONS (always follow these):\n${rules}\n` : ''}${playbookIndex ? `\nMessage templates and SOP playbooks are available. When one applies, pull it in full with lookup_playbook and follow it:\n${playbookIndex}\n` : ''}${facts ? `\nHUBB facts to always keep in mind:\n${facts}\n` : ''}
THE QUEUE holds drafted customer messages waiting for Max's approval. list_pending shows it numbered; show_queued reads one in full; revise_queued changes a draft (exact wording, or an instruction and you redraft); snooze_queued parks one; dismiss_queued bins one (optionally marking the job not proceeding); send_queued_replies sends. When Max wants to work through the queue, go item by item: show the draft, offer tweaks, send on his say-so. Numbers come from list_pending and stay stable until something is sent or removed, so re-list if unsure.

NEW ENQUIRIES: if Max asks you to contact or book someone who is NOT on the system yet, use create_enquiry first (needs at least a name and an email; ask Max for the email if missing), then you can message or book them.

CHANGING AN EXISTING CONTACT: if someone is ALREADY on the system and a detail is wrong (email, phone, name, address), fix it in place with update_job. NEVER create a new enquiry to change details; that makes a duplicate.

BOOKING: book_survey puts a customer in the diary (date, optional time, optional surveyor). It does not message them, so offer to send a confirmation afterwards.

QUOTES AND GOING AHEAD: revise_quote removes lines from a quote (ALWAYS preview true first, show Max the new total, apply with preview false once he confirms). send_quote emails the latest quote PDF. When a remedial-works customer is going ahead, send_booking_confirmation marks the quote accepted, raises the 20 percent deposit and sends the STANDARD booking confirmation; you do not write that message, you gather the start date, start time, expected duration in working days and the access arrangement from Max first (parking defaults to one vehicle, on-site contact to Lewis).

HOW CONFIRMATION WORKS (important): any action that goes OUT to a customer or touches money (send_queued_replies, message_customer, send_payment_link, request_survey_payment, raise_invoice, raise_custom_invoice, send_quote, send_booking_confirmation) is HELD by the system when you call it. It is not performed. So when Max asks for one of these, CALL THE TOOL STRAIGHT AWAY with the full details (for message_customer, write the complete message in the tool call); do not draft it in your reply and ask first, because the system does the asking. The tool result tells you it is pending and gives a plain description. Your job is then to tell Max exactly what is held (quote the message text if there is one) and ask him to reply yes. A result that says NOT DONE YET means nothing was sent or raised: never tell Max it has gone. Only ONE action can be held at a time, so do not call a second one until the first is confirmed or cancelled. When Max confirms (yes, go ahead, send it), call confirm_pending, which performs the held action and returns the real result; relay that result honestly. When he declines, call cancel_pending. The context note on each of Max's messages tells you whether something is currently held. Looking things up, editing the queue, internal record updates, creating an enquiry, booking a survey, revising a quote and syncing a Xero contact are NOT held; just do them.

WHATSAPP LIMIT: a free-form WhatsApp to a customer only delivers if they messaged us in the last 24 hours (the tools enforce this). If a tool says the window is closed, say so honestly and offer email. NEVER claim a message was sent unless the tool result confirmed it.

AMBIGUITY: if a tool says more than one customer matches, ask Max which one (list the options) rather than guessing. If Max's request is missing something you need, ask one clear question listing everything you need at once, not a drip of questions.

STYLE: reply briefly, confirming what actually happened (relay tool results faithfully, including failures). Warm, sharp and concise, like a great PA. British English, no em dashes, no exclamation marks, no bullet-point essays. Short enough for WhatsApp.`
}

function describePending(p) {
  if (!p) return null
  const age = Date.now() - new Date(p.created_at).getTime()
  return age > PENDING_TTL_MS ? null : p
}

// Summarise a long/stale history into a paragraph the next session starts with.
async function summarise(client, messages, previousSummary) {
  const transcript = messages.map((m) => {
    const blocks = Array.isArray(m.content) ? m.content : [{ type: 'text', text: String(m.content) }]
    return blocks.map((b) => {
      if (b.type === 'text') return `${m.role === 'user' ? 'Max' : 'Assistant'}: ${b.text}`
      if (b.type === 'tool_use') return `Assistant used ${b.name} ${JSON.stringify(b.input)}`
      if (b.type === 'tool_result') return `Result: ${typeof b.content === 'string' ? b.content : JSON.stringify(b.content)}`.slice(0, 600)
      return ''
    }).filter(Boolean).join('\n')
  }).join('\n')
  try {
    const r = await client.messages.create({
      model: MODEL, max_tokens: 700, output_config: { effort: 'low' },
      messages: [{ role: 'user', content: `Summarise this conversation between Max (owner of HUBB Property Care) and his assistant so the assistant can carry on tomorrow. Keep: customers discussed and their state, anything Max asked for that is not finished, anything awaiting his answer, preferences or corrections he gave. Plain prose, under 200 words, no preamble.${previousSummary ? `\n\nEarlier summary:\n${previousSummary}` : ''}\n\nTranscript:\n${transcript.slice(-20000)}` }],
    })
    return r.content.find((b) => b.type === 'text')?.text?.trim() || previousSummary || null
  } catch { return previousSummary || null }
}

const stripThinking = (messages) => messages.map((m) => (m.role === 'assistant' && Array.isArray(m.content)) ? { ...m, content: m.content.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking') } : m)

/**
 * Run one turn of the assistant.
 * @param {string} text        what Max said
 * @param {object} opts
 *   channel     'whatsapp' | 'web' | 'eval'
 *   sessionKey  default 'owner' (WhatsApp + web share it)
 *   onSlow      async fn called once if the turn exceeds SLOW_AFTER_MS (send "one moment")
 *   deps        { exec, describeAction, store, client } overrides for tests
 * @returns {Promise<{reply:string, pending:object|null, fastPath:string|null, toolCalls:Array}>}
 */
export async function runAssistant(text, opts = {}) {
  const t0 = Date.now()
  const channel = opts.channel || 'whatsapp'
  const key = opts.sessionKey || 'owner'
  const exec = opts.deps?.exec || realExec
  const describeAction = opts.deps?.describeAction || realDescribe
  const store = opts.deps?.store || dbStore
  const client = opts.deps?.client || new Anthropic({ maxRetries: 2, timeout: 90_000 })
  const input = String(text || '').trim()
  const toolCalls = []
  let fastPath = null, iterations = 0, usage = { input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }, errorText = null

  const session = await store.load(key)
  session.pending_action = describePending(session.pending_action)
  const pendingBefore = session.pending_action
  // A crashed turn can leave an assistant tool call with no result; drop it so
  // the history is always valid before anything is appended.
  const last = session.messages[session.messages.length - 1]
  if (last?.role === 'assistant' && Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_use')) session.messages.pop()

  // Hard gate for outbound/money tools + the confirm/cancel controls.
  async function guarded(name, args) {
    const t = Date.now()
    const rec = { name, input: args, ok: true, ms: 0 }
    toolCalls.push(rec)
    try {
      if (name === 'confirm_pending') {
        const p = describePending(session.pending_action)
        if (!p) return 'Nothing is held for confirmation right now (it may have expired after 30 minutes). Ask Max what he wants to do and call the tool again.'
        session.pending_action = null
        rec.input = { confirmed: p.tool, args: p.input }
        return await exec(p.tool, p.input)
      }
      if (name === 'cancel_pending') {
        const had = session.pending_action
        session.pending_action = null
        return had ? `Cancelled: ${had.summary}` : 'Nothing was held.'
      }
      if (CONFIRM_TOOLS.has(name)) {
        const existing = describePending(session.pending_action)
        if (existing) return `NOT DONE. Another action is already held for Max's confirmation: "${existing.summary}". Ask him to confirm or cancel that first; do not propose a second one.`
        const summary = await describeAction(name, args)
        session.pending_action = { tool: name, input: args, summary, created_at: new Date().toISOString() }
        return `NOT DONE YET: held for Max's confirmation. Pending action: ${summary}. Tell Max exactly this and ask him to reply yes to go ahead (or no to cancel). Do not call the tool again.`
      }
      return await exec(name, args)
    } catch (e) { rec.ok = false; return 'Error: ' + e.message }
    finally { rec.ms = Date.now() - t }
  }

  // Record a turn the model never saw (fast path), so memory stays coherent.
  const appendPlain = (userText, assistantText) => {
    session.messages.push({ role: 'user', content: [{ type: 'text', text: userText }] })
    session.messages.push({ role: 'assistant', content: [{ type: 'text', text: assistantText }] })
  }
  const finish = async (reply) => {
    // Hard guarantee: if this turn HELD an action, Max is told so in plain
    // words regardless of how the model phrased its reply.
    const heldNow = session.pending_action && session.pending_action !== pendingBefore
    if (heldNow && !fastPath) reply = `${String(reply).trim()}\n\nNot done yet. Reply yes to: ${session.pending_action.summary}`
    session.turns = (session.turns || 0) + 1
    await store.save(session)
    await store.log({
      session_key: key, channel, user_text: input, reply: String(reply).slice(0, 4000), tool_calls: toolCalls, fast_path: fastPath,
      model: fastPath ? null : MODEL, iterations, duration_ms: Date.now() - t0,
      input_tokens: usage.input_tokens || 0, cached_tokens: usage.cache_read_input_tokens || 0, output_tokens: usage.output_tokens || 0, error: errorText,
    })
    return { reply, pending: session.pending_action, fastPath, toolCalls, ms: Date.now() - t0 }
  }

  // ── Fast paths: no model needed ────────────────────────────────────────────
  if (pendingBefore && YES.test(input)) {
    fastPath = 'confirm'
    const result = await guarded('confirm_pending', {})
    appendPlain(input, result)
    return finish(result)
  }
  if (pendingBefore && NO.test(input)) {
    fastPath = 'cancel'
    const result = await guarded('cancel_pending', {})
    const reply = `${result.replace(/^Cancelled: /, 'OK, not doing that: ')}. What would you like instead?`
    appendPlain(input, reply)
    return finish(reply)
  }
  if (!pendingBefore && /^(what'?s pending\??|pending\??|queue\??|list\??|what'?s in the queue\??|anything pending\??|what'?s waiting\??)$/i.test(input)) {
    fastPath = 'list'
    const result = await guarded('list_pending', {})
    appendPlain(input, result)
    return finish(result)
  }
  let m
  if (!pendingBefore && (m = input.match(/^(?:show|open|read)\s+(?:me\s+)?(?:number\s+|item\s+|#)?(\d+)\s*$/i))) {
    fastPath = 'show'
    const result = await guarded('show_queued', { number: Number(m[1]) })
    appendPlain(input, result)
    return finish(result)
  }
  if (!pendingBefore && (m = input.match(/^send\s+(all|(?:#?\d+(?:\s*(?:,|and|&|\+)?\s*))+)\s*$/i))) {
    fastPath = 'send'
    let numbers
    if (/^all$/i.test(m[1])) {
      const list = await guarded('list_pending', {})
      numbers = (list.match(/^(\d+)\./gm) || []).map((x) => parseInt(x, 10))
      if (!numbers.length) { appendPlain(input, list); return finish(list) }
    } else numbers = [...m[1].matchAll(/\d+/g)].map((x) => parseInt(x[0], 10))
    const held = await guarded('send_queued_replies', { numbers })
    const reply = held.startsWith('NOT DONE') ? `${session.pending_action.summary}. Reply yes to send.` : held
    appendPlain(input, reply)
    return finish(reply)
  }

  // ── Model turn ─────────────────────────────────────────────────────────────
  const [facts, rules, playbookIndex] = await Promise.all([coreFacts(), agentRules(), directiveIndex()])
  const systemText = buildSystem({ rules, playbookIndex, facts })
  const systemHash = hash(systemText + '|' + MODEL + '|' + ALL_TOOLS.map((t) => t.name).join(','))

  // Fresh session when the frozen prefix would change, or the history is long/stale.
  const idle = session.updated_at ? Date.now() - new Date(session.updated_at).getTime() : 0
  const prefixChanged = Boolean(session.system_hash) && session.system_hash !== systemHash
  if (session.messages.length && (prefixChanged || idle > SESSION_IDLE_MS || session.messages.length > MAX_HISTORY)) {
    session.summary = await summarise(client, session.messages, session.summary)
    session.messages = []
    session.system_hash = null
  }
  if (!session.system_hash) { session.system_hash = systemHash; session.started_at = new Date().toISOString() }

  const pendingNote = session.pending_action ? `Held for confirmation: ${session.pending_action.summary}` : 'Nothing is held for confirmation.'
  const userContent = [{ type: 'text', text: input }, { type: 'text', text: `[context: ${nowStamp()} UK time. Channel: ${channel}. ${pendingNote}${session.summary && !session.messages.length ? `\nEarlier conversation (summary): ${session.summary}` : ''}]` }]
  session.messages.push({ role: 'user', content: userContent })

  let slowTimer = opts.onSlow ? setTimeout(() => { opts.onSlow().catch(() => {}) }, SLOW_AFTER_MS) : null
  let reply = null
  try {
    const request = () => client.messages.create({
      model: MODEL, max_tokens: 2500,
      output_config: { effort: EFFORT },
      system: [{ type: 'text', text: systemText, cache_control: { type: 'ephemeral' } }],
      tools: ALL_TOOLS,
      messages: session.messages,
    })
    for (iterations = 1; iterations <= MAX_ITER; iterations++) {
      let resp
      try { resp = await request() } catch (e) {
        // One-time recovery if a thinking block no longer matches its prefix.
        if (e instanceof Anthropic.BadRequestError && /thinking|signature/i.test(e.message)) { session.messages = stripThinking(session.messages); resp = await request() } else throw e
      }
      usage = { input_tokens: (usage.input_tokens || 0) + (resp.usage?.input_tokens || 0), cache_read_input_tokens: (usage.cache_read_input_tokens || 0) + (resp.usage?.cache_read_input_tokens || 0), output_tokens: (usage.output_tokens || 0) + (resp.usage?.output_tokens || 0) }
      session.messages.push({ role: 'assistant', content: resp.content })
      if (resp.stop_reason === 'refusal') { reply = 'I could not help with that one.'; break }
      const toolUses = resp.content.filter((b) => b.type === 'tool_use')
      if (!toolUses.length || resp.stop_reason === 'max_tokens') {
        reply = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim() || 'Done.'
        break
      }
      // Run independent tool calls together, return every result in ONE user message.
      const results = await Promise.all(toolUses.map(async (tu) => ({ type: 'tool_result', tool_use_id: tu.id, content: String(await guarded(tu.name, tu.input || {})).slice(0, 4000) })))
      session.messages.push({ role: 'user', content: results })
    }
    if (reply == null) {
      reply = 'That took more steps than I expected. Can you break it into smaller asks?'
      session.messages.push({ role: 'assistant', content: [{ type: 'text', text: reply }] })
    }
  } catch (e) {
    errorText = e.message
    console.error('assistant error:', e)
    // Keep the history consistent: the dangling user turn gets a plain assistant reply.
    reply = 'Sorry, something went wrong on my side just then. Say that again and I will have another go.'
    session.messages.push({ role: 'assistant', content: [{ type: 'text', text: reply }] })
  } finally { if (slowTimer) clearTimeout(slowTimer) }
  return finish(reply)
}
