// The knowledge base: facts the agent + drafting prompts draw on so customer
// answers and messages stay consistent and correct. Backed by the kb_entries
// table (migration 27). Every read is best-effort — a missing table or outage
// must never break drafting, so failures return empty.
import { admin } from './supabaseAdmin.js'

// Pinned entries, formatted as a compact facts block to drop into a prompt.
// Kept small on purpose — this goes into every agent/draft call.
export async function coreFacts() {
  try {
    const { data } = await admin()
      .from('kb_entries')
      .select('category, title, content')
      .eq('active', true).eq('pinned', true)
      .order('category', { ascending: true }).order('sort', { ascending: true })
    if (!data?.length) return ''
    return data.map((e) => `- [${e.category}] ${e.title}: ${e.content}`).join('\n')
  } catch { return '' }
}

// Look up entries by free-text query and/or category. Used by the agent's
// knowledge_lookup tool when a question might be answered from the KB.
export async function getKnowledge({ query, category, limit = 8 } = {}) {
  try {
    let q = admin().from('kb_entries').select('category, title, content, tags').eq('active', true)
    if (category) q = q.eq('category', category)
    const { data } = await q.order('sort', { ascending: true }).limit(200)
    let rows = data || []
    if (query) {
      const terms = String(query).toLowerCase().split(/\s+/).filter(Boolean)
      rows = rows
        .map((e) => {
          const hay = `${e.title} ${e.content} ${(e.tags || []).join(' ')}`.toLowerCase()
          const score = terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0)
          return { e, score }
        })
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((r) => r.e)
    }
    return rows.slice(0, limit)
  } catch { return [] }
}

export function formatKnowledge(rows) {
  if (!rows?.length) return 'Nothing in the knowledge base matches that.'
  return rows.map((e) => `[${e.category}] ${e.title}\n${e.content}`).join('\n\n')
}
