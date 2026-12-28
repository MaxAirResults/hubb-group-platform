import nodemailer from 'nodemailer'
import { admin } from './supabaseAdmin.js'
import { signatureHtml, signatureAttachments } from './signature.js'

const BUCKET = 'survey-files'
const DOC_LABEL = { quote: 'Quote', report: 'Survey Report', scope: 'Scope of Works' }
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function textToHtml(text) {
  const body = esc(text).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;line-height:1.6;font-size:14px">${body}</div>`
}

// Send a branded email as the business, attaching requested job PDFs. Shared by
// the office composer endpoint and the Brain / command channel. Returns messageId.
export async function sendBrandedEmail({ to, cc, subject, body, jobId, attach = [] }) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) throw new Error('Email is not connected.')
  // Guard: a drafted body sometimes starts with a "Subject: ..." line. Never let
  // that show in the email body — lift it out, and use it as the subject when we
  // do not have a real one (e.g. the generic default).
  let finalSubject = subject
  let finalBody = body
  const m = String(body || '').match(/^\s*subject\s*:\s*(.+?)\s*(?:\r?\n|$)/i)
  if (m) {
    finalBody = String(body).slice(m[0].length).replace(/^\s+/, '')
    if (!finalSubject || finalSubject === 'HUBB Group Property Care') finalSubject = m[1].trim()
  }
  subject = finalSubject
  body = finalBody
  const sb = admin()
  const attachments = []
  if (jobId && attach.length) {
    const { data: j } = await sb.from('survey_jobs').select('customer_name').eq('id', jobId).maybeSingle()
    const cust = (j?.customer_name || 'Customer').replace(/[\\/:*?"<>|]+/g, '').trim()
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
    to, cc: cc || undefined, subject,
    text: body, html: textToHtml(body) + signatureHtml(),
    attachments: [...attachments, ...signatureAttachments()],
  })
  return info.messageId
}
