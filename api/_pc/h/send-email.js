import nodemailer from 'nodemailer'
import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { signatureHtml, signatureAttachments } from '../lib/signature.js'

export const maxDuration = 30

const BUCKET = 'survey-files'
const DOC_LABEL = { quote: 'Quote', report: 'Survey Report', scope: 'Scope of Works' }

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function textToHtml(text) {
  const body = esc(text).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;line-height:1.6;font-size:14px">${body}</div>`
}

// SEND EMAIL — office only. Sends through the business Google Workspace account
// so it lands in Sent and replies thread normally in Gmail. Attaches the job's
// requested PDFs as real files.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  let profile
  try {
    profile = await requireStaff(req.headers.authorization)
  } catch (e) {
    return res.status(e.status || 401).json({ error: e.message })
  }

  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    return res.status(503).json({ error: 'Email sending is not connected yet (missing Gmail credentials).' })
  }

  const { to, cc, subject, body, jobId, attach = [] } = req.body || {}
  if (!to || !subject || !body) return res.status(400).json({ error: 'to, subject and body are required' })

  const sb = admin()
  try {
    // Build attachments from the job's documents
    const attachments = []
    let job = null
    if (jobId && attach.length) {
      const { data: j } = await sb.from('survey_jobs').select('customer_name').eq('id', jobId).maybeSingle()
      job = j
      const cust = (job?.customer_name || 'Customer').replace(/[\\/:*?"<>|]+/g, '').trim()
      const { data: docs } = await sb.storage.from(BUCKET).list(`${jobId}/documents`)
      for (const type of attach) {
        const f = (docs || []).find((d) => d.name.startsWith(`${type}-`))
        if (!f) continue
        const { data: signed } = await sb.storage.from(BUCKET).createSignedUrl(`${jobId}/documents/${f.name}`, 120)
        if (!signed?.signedUrl) continue
        const buf = Buffer.from(await (await fetch(signed.signedUrl)).arrayBuffer())
        attachments.push({ filename: `${cust} - ${DOC_LABEL[type] || type}.pdf`, content: buf, contentType: 'application/pdf' })
      }
    }

    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    })

    const info = await transporter.sendMail({
      from: `"HUBB Group Property Care" <${process.env.GMAIL_USER}>`,
      to,
      cc: cc || undefined,
      subject,
      text: body,
      html: textToHtml(body) + signatureHtml(),
      attachments: [...attachments, ...signatureAttachments()],
    })

    if (jobId) {
      await sb.from('audit_log').insert({
        job_id: jobId, user_id: profile.id, action: 'email_sent',
        detail: `Email "${subject}" sent to ${to}${attachments.length ? ` (${attachments.length} attachment${attachments.length === 1 ? '' : 's'})` : ''}`,
      })
    }

    return res.status(200).json({ ok: true, messageId: info.messageId, attached: attachments.length })
  } catch (e) {
    const msg = /Invalid login|Username and Password/i.test(e.message || '')
      ? 'Gmail rejected the login — check the app password (and that 2-Step Verification is on).'
      : e.message
    return res.status(500).json({ error: msg })
  }
}
