import * as webpush from 'web-push'
import { admin } from './supabaseAdmin.js'

// Server-side Web Push sender. Best-effort: never throws to the caller. Dead
// subscriptions (404/410) are pruned automatically.
let configured = false
function ensure() {
  if (configured) return true
  const pub = process.env.VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) return false
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:propertycare@hubbgroupltd.co.uk', pub, priv)
  configured = true
  return true
}

export async function sendPush(userId, { title, body, url }) {
  try {
    if (!ensure() || !userId) return
    const sb = admin()
    const { data: subs } = await sb.from('push_subscriptions').select('endpoint, subscription').eq('user_id', userId)
    if (!subs?.length) return
    const payload = JSON.stringify({ title, body: body || '', url: url || '/office/surveys' })
    await Promise.all(subs.map(async (s) => {
      try {
        await webpush.sendNotification(s.subscription, payload)
      } catch (e) {
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await sb.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
        }
      }
    }))
  } catch {
    // best effort
  }
}

// Push to every active office user (admin/owner/manager).
export async function pushStaff({ title, body, url }) {
  try {
    if (!ensure()) return
    const sb = admin()
    const { data: staff } = await sb.from('pc_profiles').select('id').in('role', ['admin', 'owner', 'manager']).not('active', 'is', false)
    await Promise.all((staff || []).map((s) => sendPush(s.id, { title, body, url })))
  } catch {
    // best effort
  }
}
