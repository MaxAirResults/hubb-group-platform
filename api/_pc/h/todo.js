import { requireUser } from '../../_lib/supabaseAdmin.js'
import { admin } from '../lib/supabaseAdmin.js'
import { computeTodo } from '../../_lib/todo.js'

export const maxDuration = 60

// The To do list for the office. GET ?division_id= → items for that division (or all the
// caller may see). POST { id, action: snooze|done|undo, days } → remembers it.
export default async function handler(req, res) {
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const sb = admin()
  const { data: divs } = await sb.from('divisions').select('id, name')
  const mine = caller.profile?.is_group_owner ? divs.map((d) => d.id) : caller.memberships.filter((m) => ['admin', 'manager'].includes(m.role)).map((m) => m.division_id)
  if (!mine.length) return res.status(403).json({ error: 'The To do list is for the office' })
  try {
    if (req.method === 'GET') {
      const want = req.query?.division_id && mine.includes(req.query.division_id) ? [req.query.division_id] : mine
      const items = await computeTodo(sb, { divisionIds: want.length === divs.length ? null : want })
      const { data: people } = await sb.from('profiles').select('id, full_name')
      const nm = Object.fromEntries((people || []).map((p) => [p.id, p.full_name]))
      return res.status(200).json({ items: items.map((i) => ({ ...i, owner: i.owner_id ? nm[i.owner_id] || null : null, division: divs.find((d) => d.id === i.division_id)?.name || null })) })
    }
    if (req.method === 'POST') {
      const { id, action, days, division_id } = req.body || {}
      if (!id || !['snooze', 'done', 'undo'].includes(action)) return res.status(400).json({ error: 'id and action (snooze|done|undo) are required' })
      if (division_id && !mine.includes(division_id)) return res.status(403).json({ error: 'Not your division' })
      const row = { item_id: id, division_id: division_id || null, by_id: caller.user.id, updated_at: new Date().toISOString() }
      if (action === 'snooze') { row.snoozed_until = new Date(Date.now() + (Number(days) || 3) * 86400000).toISOString().slice(0, 10); row.done_at = null }
      if (action === 'done') { row.done_at = new Date().toISOString(); row.snoozed_until = null }
      if (action === 'undo') { row.done_at = null; row.snoozed_until = null }
      const { error } = await sb.from('todo_state').upsert(row, { onConflict: 'item_id' })
      if (error) return res.status(500).json({ error: error.message })
      return res.status(200).json({ ok: true })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (e) { return res.status(500).json({ error: e.message }) }
}
