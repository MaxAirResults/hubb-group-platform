import { admin, requireUser, canManage } from './_lib/supabaseAdmin.js'

// Office edits a person's account: name, login email, mobile, a new password
// (told to them by the office), and whether they can sign in at all. Group
// owner, or an admin of a division the person belongs to. The group owner's
// own account can only be edited by a group owner.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const { profile_id, full_name, email, phone, password, active, pay_type, day_rate } = req.body || {}
  if (!profile_id) return res.status(400).json({ error: 'profile_id is required' })
  if (password != null && password !== '' && String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' })

  const sb = admin()
  const { data: target } = await sb.from('profiles').select('id, full_name, email, is_group_owner').eq('id', profile_id).maybeSingle()
  if (!target) return res.status(404).json({ error: 'Person not found' })
  const { data: theirs } = await sb.from('division_members').select('division_id').eq('profile_id', profile_id)
  const allowed = caller.profile?.is_group_owner || (!target.is_group_owner && (theirs || []).some((m) => canManage(caller, m.division_id)))
  if (!allowed) return res.status(403).json({ error: 'Only the group owner or an admin of their division can edit this account' })
  if (target.is_group_owner && active === false && target.id === caller.user.id) return res.status(400).json({ error: 'You cannot switch off your own account' })

  try {
    const auth = {}
    if (email && email.trim().toLowerCase() !== (target.email || '').toLowerCase()) { auth.email = email.trim().toLowerCase(); auth.email_confirm = true }
    if (password) auth.password = String(password)
    if (active === false) auth.ban_duration = '876000h'
    if (active === true) auth.ban_duration = 'none'
    if (full_name) auth.user_metadata = { full_name }
    if (Object.keys(auth).length) {
      const { error } = await sb.auth.admin.updateUserById(profile_id, auth)
      if (error) throw error
    }
    const patch = {}
    if (full_name) patch.full_name = full_name.trim()
    if (auth.email) patch.email = auth.email
    if (phone !== undefined) patch.phone = phone || null
    if (active === true || active === false) patch.active = active
    if (pay_type === 'share' || pay_type === 'day_rate') { patch.pay_type = pay_type; patch.day_rate = pay_type === 'day_rate' ? Number(day_rate) || 0 : null }
    if (Object.keys(patch).length) { const { error } = await sb.from('profiles').update(patch).eq('id', profile_id); if (error) throw error }
    return res.status(200).json({ ok: true, changed: [...Object.keys(patch), ...(password ? ['password'] : [])] })
  } catch (e) {
    if (/already|registered|exists/i.test(e.message)) return res.status(409).json({ error: 'Another login already uses that email.' })
    return res.status(500).json({ error: e.message })
  }
}
