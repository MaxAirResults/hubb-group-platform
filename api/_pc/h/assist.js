import { requireUser } from '../../_lib/supabaseAdmin.js'
import { admin } from '../lib/supabaseAdmin.js'
import { askAssistant, transcript } from '../../_lib/assistantGroup.js'

export const maxDuration = 120

// The app-wide assistant. GET → this person's recent conversation. POST { text, division_id, reset } → { reply }.
// Office roles only (admin or manager somewhere, or the group owner).
export default async function handler(req, res) {
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const office = caller.profile?.is_group_owner || caller.memberships.some((m) => ['admin', 'manager'].includes(m.role))
  if (!office) return res.status(403).json({ error: 'The assistant is for the office' })
  if (req.method === 'GET') return res.status(200).json(await transcript(caller.user.id))
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const text = String(req.body?.text || '').trim()
  if (!text) return res.status(400).json({ error: 'text is required' })
  try {
    const sb = admin()
    const { data: divs } = await sb.from('divisions').select('id, name, slug')
    const mine = caller.profile?.is_group_owner ? divs.map((d) => d.id) : caller.memberships.filter((m) => ['admin', 'manager'].includes(m.role)).map((m) => m.division_id)
    const chosen = req.body.division_id && mine.includes(req.body.division_id) ? [req.body.division_id] : mine
    const divisionName = chosen.length === 1 ? divs.find((d) => d.id === chosen[0])?.name : null
    const pcDivisionId = divs.find((d) => d.slug === 'property_care')?.id || null
    const out = await askAssistant({ text, userId: caller.user.id, who: caller.profile?.full_name || 'the office', divisionIds: chosen.length === divs.length ? null : chosen, divisionName, pcDivisionId, reset: Boolean(req.body.reset) })
    return res.status(200).json(out)
  } catch (e) { return res.status(e.status || 500).json({ error: e.message }) }
}
