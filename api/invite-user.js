import { admin, requireUser, canManage } from './_lib/supabaseAdmin.js'

// Office adds a person: creates their login with a starting password, their
// profile, and their membership of the division. The office tells them the
// password; they change it with "Forgot your password?". Group owner or a
// division admin only.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }

  const { email, full_name, phone, password, division_id, division_ids, role } = req.body || {}
  const targets = [...new Set([...(division_ids || []), ...(division_id ? [division_id] : [])])]
  if (!email || !full_name || !password || !targets.length || !role) {
    return res.status(400).json({ error: 'email, full_name, password, a division and a role are required' })
  }
  if (!['admin', 'manager', 'engineer', 'surveyor'].includes(role)) return res.status(400).json({ error: 'Invalid role' })
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' })
  for (const d of targets) if (!canManage(caller, d)) return res.status(403).json({ error: 'Only a division admin or the group owner can add people' })

  const sb = admin()
  try {
    // Already a user (e.g. in another division)? Reuse them.
    const { data: existing } = await sb.from('profiles').select('id').ilike('email', email).maybeSingle()
    let userId = existing?.id
    if (!userId) {
      const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } })
      if (error) throw error
      userId = data.user.id
    }
    const { error: pErr } = await sb.from('profiles').upsert({ id: userId, full_name, email, phone: phone || null, active: true }, { onConflict: 'id' })
    if (pErr) throw pErr
    const { error: mErr } = await sb.from('division_members').upsert(targets.map((d) => ({ division_id: d, profile_id: userId, role })), { onConflict: 'division_id,profile_id' })
    if (mErr) throw mErr
    return res.status(200).json({ ok: true, id: userId, existing: Boolean(existing) })
  } catch (e) {
    if (/already|registered|exists/i.test(e.message)) return res.status(409).json({ error: 'A login with that email already exists.' })
    return res.status(500).json({ error: e.message })
  }
}
