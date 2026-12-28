import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { sendMessage } from '../lib/ghl.js'
import { alertMax } from '../lib/alert.js'

export const maxDuration = 30

// Send a WhatsApp (or SMS) reply to a customer via GHL. Used for replying to an
// inbound message on the same channel it arrived on. Because the customer has
// just messaged us, Meta's 24-hour window is open, so a free-form message sends
// without a template. Office only.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let profile
  try { profile = await requireStaff(req.headers.authorization) }
  catch (e) { return res.status(e.status || 401).json({ error: e.message }) }

  const { jobId, message, channel } = req.body || {}
  if (!jobId || !message?.trim()) return res.status(400).json({ error: 'jobId and message are required' })

  const sb = admin()
  try {
    const { data: job } = await sb.from('survey_jobs').select('ghl_contact_id, customer_name').eq('id', jobId).maybeSingle()
    if (!job) return res.status(404).json({ error: 'Job not found' })
    if (!job.ghl_contact_id) return res.status(409).json({ error: 'No GHL contact linked to this job, so a WhatsApp/SMS reply cannot be sent. Reply by email instead.' })

    const type = channel === 'sms' ? 'SMS' : 'WhatsApp'
    const result = await sendMessage({ type, contactId: job.ghl_contact_id, message })

    await sb.from('audit_log').insert({
      job_id: jobId, user_id: profile.id, action: 'whatsapp_reply_sent',
      detail: `${type} reply sent to ${job.customer_name || 'customer'}`,
    })
    return res.status(200).json({ ok: true, messageId: result?.messageId || null })
  } catch (e) {
    await alertMax(`WhatsApp reply failed — ${jobId}`, `A ${channel || 'WhatsApp'} reply could not be sent: ${String(e.message).slice(0, 200)}`, jobId)
    const msg = /24 hours|window/i.test(e.message || '')
      ? 'The 24-hour WhatsApp window has closed for this customer. Reply by email, or ask them to message again.'
      : (e.message || 'Could not send.')
    return res.status(500).json({ error: msg })
  }
}
