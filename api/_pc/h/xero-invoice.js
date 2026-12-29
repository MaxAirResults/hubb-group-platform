import { requireStaff } from '../lib/supabaseAdmin.js'
import { raiseWorksInvoice } from '../lib/invoicing.js'

export const maxDuration = 30

// WORKS INVOICING (office only): deposit or balance in Xero + a Stripe link.
// One code path with the WhatsApp assistant (lib/invoicing.js), so the order
// form's discount and any deposit taken on the doorstep are honoured everywhere.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try { await requireStaff(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const { jobId, kind } = req.body || {}
  if (!jobId || !['deposit', 'balance'].includes(kind)) return res.status(400).json({ error: 'jobId and kind (deposit|balance) are required' })
  try {
    const r = await raiseWorksInvoice({ jobId, kind })
    return res.status(200).json({ ok: true, ...r })
  } catch (e) {
    const code = /already raised/.test(e.message) ? 409 : /not connected|not configured/.test(e.message) ? 503 : 500
    return res.status(code).json({ error: e.message || 'Could not raise the invoice.' })
  }
}
