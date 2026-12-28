import { runAgent } from '../lib/agent.js'
import { requireStaff } from '../lib/supabaseAdmin.js'

// Drafting several items with the model can take a while.
export const maxDuration = 300

// THE BRAIN SCHEDULER. Invoked two ways:
//   1) Vercel Cron (a few times a day) — authenticated by the CRON_SECRET that
//      Vercel sends as `Authorization: Bearer <CRON_SECRET>`.
//   2) An office user tapping "Check now" in the app — authenticated as staff.
// Either way it computes what's due, pre-drafts it, queues it for approval, and
// notifies staff. It never sends anything to a customer.
export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  const isCron = secret && (bearer === secret || req.query?.secret === secret)

  if (!isCron) {
    try { await requireStaff(req.headers.authorization) }
    catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  }

  try {
    // A human tapping "Check now" works a bigger batch than the scheduled run.
    const limit = isCron ? 7 : 12
    const result = await runAgent({ limit })
    return res.status(200).json({ ok: true, ...result })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}
