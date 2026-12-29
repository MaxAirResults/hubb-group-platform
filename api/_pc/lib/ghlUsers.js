import { admin } from './supabaseAdmin.js'
import { ghl, ghlLocationId } from './ghl.js'

// GHL users ↔ app profiles, matched on email. Cached for the life of the function instance.
let cache = null
async function users() {
  if (cache) return cache
  const u = await ghl(`/users/?locationId=${ghlLocationId()}`)
  cache = (u.users || []).map((x) => ({ id: x.id, email: String(x.email || '').toLowerCase(), name: x.name }))
  return cache
}
export async function ghlUserIdForProfile(profileId) {
  if (!profileId) return null
  try {
    const { data: p } = await admin().from('pc_profiles').select('email').eq('id', profileId).maybeSingle()
    if (!p?.email) return null
    return (await users()).find((u) => u.email === p.email.toLowerCase())?.id || null
  } catch { return null }
}
export async function profileIdForGhlUser(ghlUserId) {
  if (!ghlUserId) return null
  try {
    const u = (await users()).find((x) => x.id === ghlUserId)
    if (!u?.email) return null
    const { data: p } = await admin().from('pc_profiles').select('id').ilike('email', u.email).maybeSingle()
    return p?.id || null
  } catch { return null }
}
// Put the surveyor on the GHL appointment so the GHL calendar shows the right person.
export async function assignAppointment(appointmentId, ghlUserId) {
  if (!appointmentId || !ghlUserId) return { skipped: 'no appointment or user' }
  try { await ghl(`/calendars/events/appointments/${appointmentId}`, { method: 'PUT', body: { assignedUserId: ghlUserId } }); return { ok: true } }
  catch (e) { return { skipped: e.message.slice(0, 160) } }
}
