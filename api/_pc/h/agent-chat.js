import { requireStaff, admin } from '../lib/supabaseAdmin.js'
import { runAssistant } from '../lib/assistant.js'

export const maxDuration = 120

// WEB CHAT with the assistant (office only). Same brain and the SAME memory as
// the WhatsApp channel (session 'owner'), so a thread started on the phone
// carries on in the browser and vice versa.
//   GET  → recent transcript (text only) + the action held for confirmation
//   POST { text } → { reply, pending }
export default async function handler(req, res) {
  try { await requireStaff(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }

  if (req.method === 'GET') {
    const { data } = await admin().from('agent_sessions').select('messages, pending_action, summary, updated_at').eq('key', 'owner').maybeSingle()
    const turns = []
    for (const m of data?.messages || []) {
      const blocks = Array.isArray(m.content) ? m.content : [{ type: 'text', text: String(m.content) }]
      const text = blocks.filter((b) => b.type === 'text' && !/^\[context:/.test(b.text)).map((b) => b.text).join('\n').trim()
      if (text) turns.push({ role: m.role, text })
      const tools = blocks.filter((b) => b.type === 'tool_use').map((b) => b.name)
      if (tools.length) turns.push({ role: 'tool', text: tools.join(', ') })
    }
    const p = data?.pending_action
    const live = p && (Date.now() - new Date(p.created_at).getTime()) < 30 * 60 * 1000 ? p : null
    return res.status(200).json({ turns: turns.slice(-80), pending: live, summary: data?.summary || null, updatedAt: data?.updated_at || null })
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const text = String(req.body?.text || '').trim()
  if (!text) return res.status(400).json({ error: 'text is required' })
  try {
    const out = await runAssistant(text, { channel: 'web', sessionKey: 'owner' })
    return res.status(200).json({ reply: out.reply, pending: out.pending, ms: out.ms, fastPath: out.fastPath })
  } catch (e) {
    console.error('agent-chat error:', e)
    return res.status(500).json({ error: e.message })
  }
}
