import { admin, requireUser } from '../lib/supabaseAdmin.js'
import { sendPush } from '../lib/push.js'

// Store a device's Web Push subscription for the signed-in user (upsert by
// endpoint), or send that user a test push ({ test: true }).
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let user
  try { ({ user } = await requireUser(req.headers.authorization)) }
  catch (e) { return res.status(e.status || 401).json({ error: e.message }) }

  if (req.body?.test) {
    await sendPush(user.id, { title: 'HUBB Property Care', body: 'Push notifications are working on this device ✓', url: '/office/surveys' })
    return res.status(200).json({ ok: true, test: true })
  }

  const { subscription } = req.body || {}
  if (!subscription?.endpoint) return res.status(400).json({ error: 'A valid subscription is required.' })

  const sb = admin()
  try {
    await sb.from('push_subscriptions').upsert(
      { user_id: user.id, endpoint: subscription.endpoint, subscription },
      { onConflict: 'endpoint' }
    )
    return res.status(200).json({ ok: true })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}
