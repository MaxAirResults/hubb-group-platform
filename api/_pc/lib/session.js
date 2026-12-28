// Assistant memory. One row per session key in agent_sessions holds the full
// Anthropic message history (append-only within a session — thinking blocks
// are bound to the exact prefix that produced them, so we never edit or trim
// the middle; when it gets long or stale we SUMMARISE and start a fresh
// history carrying the summary), plus the single PENDING ACTION awaiting Max's
// confirmation. Also the per-turn agent_log. Two stores share one interface:
// dbStore (Supabase, production) and memoryStore (in-process, for the eval
// suite) so the assistant can be exercised without touching live data.
import { admin } from './supabaseAdmin.js'

const blank = (key) => ({ key, messages: [], summary: null, system_hash: null, pending_action: null, turns: 0, started_at: null, updated_at: null })

export const dbStore = {
  async load(key) {
    try {
      const { data } = await admin().from('agent_sessions').select('*').eq('key', key).maybeSingle()
      return data ? { ...blank(key), ...data, messages: Array.isArray(data.messages) ? data.messages : [] } : blank(key)
    } catch { return blank(key) }
  },
  async save(session) {
    const row = {
      key: session.key,
      messages: session.messages,
      summary: session.summary || null,
      system_hash: session.system_hash || null,
      pending_action: session.pending_action || null,
      turns: session.turns || 0,
      started_at: session.started_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    const { error } = await admin().from('agent_sessions').upsert(row, { onConflict: 'key' })
    if (error) console.error('agent_sessions save failed:', error.message)
  },
  async log(entry) {
    try { await admin().from('agent_log').insert(entry) } catch (e) { console.error('agent_log failed:', e.message) }
  },
}

export function memoryStore() {
  const rows = new Map()
  const logs = []
  return {
    rows, logs,
    async load(key) { return rows.get(key) ? structuredClone(rows.get(key)) : blank(key) },
    async save(session) { rows.set(session.key, structuredClone({ ...session, updated_at: new Date().toISOString() })) },
    async log(entry) { logs.push(entry) },
  }
}
