import { runAssistant } from '../lib/assistant.js'
import { sendMessage, findOrCreateContact } from '../lib/ghl.js'

export const maxDuration = 120

const digits = (s) => String(s || '').replace(/\D/g, '')
const OWNER = digits(process.env.AGENT_OWNER_PHONE || '')

// OWNER COMMAND CHANNEL. GHL fires this on an inbound WhatsApp message. If the
// message is from Max's number (and the shared secret matches), his text goes
// to the assistant (shared memory with the web chat) and the reply comes back
// on WhatsApp. Anyone else is ignored (customers are handled by the brain scan).
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const secret = req.query?.secret || req.headers['x-agent-secret']
  if (!process.env.AGENT_CMD_SECRET || secret !== process.env.AGENT_CMD_SECRET) {
    return res.status(401).json({ error: 'unauthorized' })
  }

  const b = req.body || {}
  const cd = b.customData || {}
  const phone = digits(b.phone || cd.Phone || cd.phone || b.contact_phone || b.from || b.contact?.phone || '')
  // GHL sends the inbound text at message.body (message is an object), and we
  // also mapped it to customData.Message. Handle both plus plain-string fallbacks.
  const msgField = (b.message && typeof b.message === 'object') ? b.message.body : b.message
  const text = String(cd.Message || cd.message || msgField || b.body || b.text || '').trim()
  if (!phone || !text) return res.status(200).json({ ignored: true, reason: 'no phone/text in payload' })

  // Only Max (match on the last 10 digits, so +44… / 0… both work).
  if (!OWNER || phone.slice(-10) !== OWNER.slice(-10)) return res.status(200).json({ ignored: true })

  try {
    const contactId = b.contact_id || b.contactId || b.contact?.id || await findOrCreateContact({ phone: '+' + phone })
    const { reply } = await runAssistant(text, {
      channel: 'whatsapp',
      sessionKey: 'owner',
      // If a turn runs long, let Max know it is being worked on rather than leaving silence.
      onSlow: () => sendMessage({ type: 'WhatsApp', contactId, message: 'On it, one moment.' }),
    })
    await sendMessage({ type: 'WhatsApp', contactId, message: String(reply).slice(0, 1500) })
    return res.status(200).json({ ok: true })
  } catch (e) {
    // 200 so GHL does not retry-storm; log for us.
    console.error('agent-command error:', e.message)
    return res.status(200).json({ error: e.message })
  }
}
