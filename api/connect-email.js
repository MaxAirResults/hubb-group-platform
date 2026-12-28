import nodemailer from 'nodemailer'
import { signatureHtml, signatureAttachments } from './_lib/signature.js'
import { admin, requireUser, canManage } from './_lib/supabaseAdmin.js'

// Connect the division's mailbox: a Gmail address and an app password. We
// check the login works and send the caller a test email before saving, so a
// mistyped password never sits there silently failing. Admins only.
export default async function handler(req, res) {
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const { division_id, user, pass, from_name } = req.body || {}
  if (!division_id) return res.status(400).json({ error: 'division_id is required' })
  if (!canManage(caller, division_id)) return res.status(403).json({ error: 'Only a division admin or the group owner can connect the mailbox' })
  const sb = admin()

  if (req.method === 'DELETE') {
    await sb.from('division_integrations').upsert({ division_id, provider: 'email', secret: null, external_id: null, external_name: null, updated_at: new Date().toISOString() }, { onConflict: 'division_id,provider' })
    return res.status(200).json({ ok: true })
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!user || !pass) return res.status(400).json({ error: 'The Gmail address and app password are both needed' })
  const { data: d } = await sb.from('divisions').select('name, legal_entity, accent, company').eq('id', division_id).single()
  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user, pass: String(pass).replace(/\s+/g, '') } })
  try {
    await transporter.verify()
    const to = caller.user.email
    await transporter.sendMail({ from: `"${from_name || d?.legal_entity}" <${user}>`, to, subject: `HUBB Group platform - ${d?.legal_entity} mailbox connected`,
      text: `This mailbox (${user}) is now connected to the HUBB Group platform for ${d?.legal_entity}. Invoices, reports and reminders will be sent from it.`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;line-height:1.6;font-size:14px"><p>This mailbox (${user}) is now connected to the HUBB Group platform for ${d?.legal_entity}. Invoices, reports and reminders will be sent from it, signed off like this:</p></div>${signatureHtml(d, user)}`,
      attachments: signatureAttachments(d) })
  } catch (e) {
    return res.status(400).json({ error: `Gmail refused the login: ${e.message}. Check the address, and that this is an app password (Google account → Security → 2-step verification → App passwords), not the normal password.` })
  }
  await sb.from('division_integrations').upsert({ division_id, provider: 'email', secret: String(pass).replace(/\s+/g, ''), external_id: user, external_name: from_name || d?.legal_entity,
    connected_by: caller.user.id, connected_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'division_id,provider' })
  return res.status(200).json({ ok: true, sent_to: caller.user.email })
}
