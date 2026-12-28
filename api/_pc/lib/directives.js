// Agent directives: the standing RULES Max sets, his TEMPLATE library, and SOP
// playbooks (agent_directives table, migration 28). Rules are injected into the
// agent's prompt so it always follows them; templates + SOPs are surfaced by
// title and pulled in full via the lookup tool. Every read is best-effort —
// a missing table or outage must never break the agent, so failures return empty.
import { admin } from './supabaseAdmin.js'

// Active rules, formatted for prompt injection. Kept whole — these are the
// house rules the agent must always obey.
export async function agentRules() {
  try {
    const { data } = await admin()
      .from('agent_directives')
      .select('title, content')
      .eq('kind', 'rule').eq('active', true)
      .order('sort', { ascending: true })
    if (!data?.length) return ''
    return data.map((r) => `- ${r.title}${r.content && r.content !== r.title ? `: ${r.content}` : ''}`).join('\n')
  } catch { return '' }
}

// Index of available templates + SOPs (title + when-to-use), so the agent knows
// what it can pull with lookup_playbook. Full bodies stay out of the prompt.
export async function directiveIndex() {
  try {
    const { data } = await admin()
      .from('agent_directives')
      .select('kind, title, trigger')
      .in('kind', ['template', 'sop']).eq('active', true)
      .order('kind', { ascending: true }).order('sort', { ascending: true })
    if (!data?.length) return ''
    const t = data.filter((d) => d.kind === 'template')
    const s = data.filter((d) => d.kind === 'sop')
    const fmt = (d) => `  - ${d.title}${d.trigger ? ` (use when: ${d.trigger})` : ''}`
    return [
      t.length ? `Templates available:\n${t.map(fmt).join('\n')}` : '',
      s.length ? `Playbooks (SOPs) available:\n${s.map(fmt).join('\n')}` : '',
    ].filter(Boolean).join('\n')
  } catch { return '' }
}

// Look up a template or SOP in full by free-text query (used by the lookup tool).
export async function lookupDirective({ query, kind }) {
  try {
    let q = admin().from('agent_directives').select('kind, title, content, trigger, tags').eq('active', true).in('kind', kind ? [kind] : ['template', 'sop'])
    const { data } = await q.order('sort', { ascending: true }).limit(200)
    let rows = data || []
    if (query) {
      const terms = String(query).toLowerCase().split(/\s+/).filter(Boolean)
      rows = rows
        .map((e) => {
          const hay = `${e.title} ${e.content} ${e.trigger || ''} ${(e.tags || []).join(' ')}`.toLowerCase()
          return { e, score: terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0) }
        })
        .filter((r) => r.score > 0).sort((a, b) => b.score - a.score).map((r) => r.e)
    }
    return rows.slice(0, 5)
  } catch { return [] }
}

export function formatDirectives(rows) {
  if (!rows?.length) return 'Nothing in the template/SOP library matches that.'
  return rows.map((e) => `[${e.kind}] ${e.title}${e.trigger ? `\n(when: ${e.trigger})` : ''}\n${e.content}`).join('\n\n')
}
