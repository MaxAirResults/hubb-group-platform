import Anthropic from '@anthropic-ai/sdk'
import { admin } from './supabaseAdmin.js'
import { TOOLS, exec } from './assistantTools.js'
import { coreFacts } from '../_pc/lib/knowledge.js'
import { agentRules } from '../_pc/lib/directives.js'

// The app-wide assistant: on demand, read-only, one conversation per person.
// It answers from the live database through the tools in assistantTools.js and
// keeps a short memory per user in agent_sessions (key user:<id>).
const MODEL = process.env.AGENT_MODEL && process.env.AGENT_MODEL !== '[SENSITIVE]' ? process.env.AGENT_MODEL : 'claude-sonnet-5-5'
const MAX_ITER = 8
const MAX_HISTORY = 40

function system({ who, divisionName, facts, rules }) {
  return `You are the HUBB Group office assistant, talking to ${who}. HUBB Group is a UK property services business with two divisions: Leak Detection (HUBB Group Maintenance Ltd) and Property Care (HUBB Group Property Care Ltd: damp, mould, ventilation, insulation, timber). Property Care has three parts: free surveys quoted on site, paid damp surveys with a written report, and remedial works.

${divisionName ? `They are currently looking at ${divisionName}. Default to that division unless they say otherwise.` : 'They can see every division.'}

You answer questions by looking things up with your tools. Never guess at live data: find the customer or job first, then read its detail. When a name matches more than one job, list the options and ask which. Dates are UK (today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' })}). Money in pounds.

You are read-only: you do not send messages, raise invoices or change records. If asked to, say where in the app that is done (for example: email a quote from the quote page; book a crew from the job page; connect Xero under Settings).
${rules ? `\nHouse rules the office has set:\n${rules}\n` : ''}${facts ? `\nFacts to keep in mind:\n${facts}\n` : ''}
Style: short, plain British English, no em dashes, no exclamation marks. Lead with the answer. Use a brief list only for several parallel items. Relay what the tools returned faithfully, including "nothing found".`
}

export async function askAssistant({ text, userId, who, divisionIds, divisionName, pcDivisionId, reset }) {
  if (!process.env.ANTHROPIC_API_KEY) throw Object.assign(new Error('The assistant is not switched on yet (no Anthropic key).'), { status: 503 })
  const sb = admin()
  const key = `user:${userId}`
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  let { data: sess } = await sb.from('agent_sessions').select('*').eq('key', key).maybeSingle()
  let messages = !reset && sess?.messages && Array.isArray(sess.messages) ? sess.messages : []
  if (messages.length > MAX_HISTORY) messages = messages.slice(-MAX_HISTORY)
  // never start a history on a dangling tool_use
  while (messages.length && messages[0].role !== 'user') messages.shift()
  const [facts, rules] = await Promise.all([coreFacts().catch(() => ''), agentRules().catch(() => '')])
  messages.push({ role: 'user', content: text })
  const toolCalls = []
  let reply = ''
  for (let i = 0; i < MAX_ITER; i++) {
    const r = await client.messages.create({ model: MODEL, max_tokens: 1200, system: system({ who, divisionName, facts, rules }), tools: TOOLS, messages })
    messages.push({ role: 'assistant', content: r.content })
    const uses = r.content.filter((b) => b.type === 'tool_use')
    const texts = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
    if (!uses.length) { reply = texts; break }
    const results = await Promise.all(uses.map(async (u) => {
      const t0 = Date.now()
      let out
      try { out = await exec(sb, u.name, u.input || {}, { divisionIds, pcDivisionId }) } catch (e) { out = `Error: ${e.message}` }
      toolCalls.push({ name: u.name, input: u.input, ms: Date.now() - t0 })
      return { type: 'tool_result', tool_use_id: u.id, content: String(out).slice(0, 12000) }
    }))
    messages.push({ role: 'user', content: results })
    if (i === MAX_ITER - 1) reply = texts || 'I ran out of steps looking that up. Ask me a narrower question.'
  }
  await sb.from('agent_sessions').upsert({ key, messages, turns: (sess?.turns || 0) + 1, updated_at: new Date().toISOString(), started_at: sess?.started_at || new Date().toISOString() }, { onConflict: 'key' })
  await sb.from('agent_log').insert({ session_key: key, channel: 'web', user_text: text, reply, tool_calls: toolCalls, model: MODEL }).then(() => null, () => null)
  return { reply, toolCalls }
}

export async function transcript(userId) {
  const { data } = await admin().from('agent_sessions').select('messages, updated_at').eq('key', `user:${userId}`).maybeSingle()
  const turns = []
  for (const m of data?.messages || []) {
    const blocks = Array.isArray(m.content) ? m.content : [{ type: 'text', text: String(m.content) }]
    const t = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
    if (t) turns.push({ role: m.role, text: t })
  }
  return { turns: turns.slice(-60), updatedAt: data?.updated_at || null }
}
