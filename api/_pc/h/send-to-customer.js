import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { alertMax } from '../lib/alert.js'
import {
  findOrCreateContact,
  setContactFields,
  sendMessage,
} from '../lib/ghl.js'
import { FIELD, WA_TEMPLATE } from '../lib/ghlConfig.js'
import { syncJobOpportunity } from '../lib/opportunity.js'

const BUCKET = 'survey-files'
const fmtGBP = (n) => `£${(Number(n) || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  let profile
  try {
    profile = await requireStaff(req.headers.authorization)
  } catch (e) {
    return res.status(e.status || 401).json({ error: e.message })
  }

  const jobId = req.body?.jobId
  if (!jobId) return res.status(400).json({ error: 'jobId required' })

  const sb = admin()
  const channels = { numbers: null, email: null, whatsapp: null }

  try {
    // ── Load everything ──────────────────────────────────────────
    const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).single()
    if (!job) return res.status(404).json({ error: 'Job not found' })
    const { data: quote } = await sb.from('quotes').select('*').eq('job_id', jobId).single()
    const { data: docs } = await sb.storage.from(BUCKET).list(`${jobId}/documents`)
    const quoteFile = (docs || []).find((f) => f.name.startsWith('quote-'))
    const reportFile = (docs || []).find((f) => f.name.startsWith('report-'))
    const signed = async (f) => f
      ? (await sb.storage.from(BUCKET).createSignedUrl(`${jobId}/documents/${f.name}`, 31536000)).data?.signedUrl
      : null
    const quoteUrl = await signed(quoteFile)
    const reportUrl = await signed(reportFile)

    // ── GHL contact (link or find/create) ────────────────────────
    let contactId = job.ghl_contact_id
    if (!contactId) {
      const [firstName, ...rest] = (job.customer_name || '').split(' ')
      contactId = await findOrCreateContact({
        phone: job.customer_phone,
        email: job.customer_email,
        firstName,
        lastName: rest.join(' '),
      })
      await sb.from('survey_jobs').update({ ghl_contact_id: contactId }).eq('id', jobId)
    }

    // ── Numbers push (custom fields + opportunity) ───────────────
    try {
      await setContactFields(contactId, [
        { id: FIELD.quoteNumber, value: quote?.quote_number || '' },
        { id: FIELD.quoteTotal, value: String(quote?.total_inc_vat ?? '') },
        { id: FIELD.quoteStatus, value: 'Quote sent' },
        { id: FIELD.quoteLink, value: quoteUrl || '' },
      ])
      // Move the job's card to Quote/Report Sent on the HUBB INBOUND SURVEY
      // pipeline (same single card the whole job lives on).
      await syncJobOpportunity({ ...job, ghl_contact_id: contactId }, 'quote_sent', { monetaryValue: Number(quote?.total_inc_vat) || 0 })
      channels.numbers = { ok: true }
    } catch (e) {
      channels.numbers = { ok: false, error: e.message }
    }

    // ── Email via GHL (both PDFs attached) ───────────────────────
    try {
      const attachments = [quoteUrl, reportUrl].filter(Boolean)
      await sendMessage({
        type: 'Email',
        contactId,
        subject: `Your Damp Survey Quotation — HUBB Group Property Care [${quote?.quote_number || ''}]`,
        html: emailHtml(job, quote),
        attachments,
      })
      channels.email = { ok: true }
    } catch (e) {
      channels.email = { ok: false, error: e.message }
    }

    // ── WhatsApp (two templates: quote + report) ─────────────────
    // NOTE: template-send params verified against GHL once templates are
    // approved. Best-effort — failure here does not block the send.
    channels.whatsapp = await sendWhatsApp({ contactId, job, quote, quoteUrl, reportUrl })

    // ── Record the send ──────────────────────────────────────────
    const now = new Date().toISOString()
    await sb.from('quotes').update({ sent_to_customer_at: now, sent_by: profile.id }).eq('job_id', jobId)
    await sb.from('survey_jobs').update({ status: 'quote_sent', updated_at: now }).eq('id', jobId)
    await sb.from('audit_log').insert({
      job_id: jobId, user_id: profile.id, action: 'quote_sent',
      detail: `Quote ${quote?.quote_number} sent to ${job.customer_email} (wa:${channels.whatsapp?.ok ? 'ok' : 'pending'}, email:${channels.email?.ok ? 'ok' : 'fail'})`,
    })
    if (channels.email && !channels.email.ok) {
      await alertMax(`Quote email FAILED — ${job.customer_name || 'customer'}`, `Quote ${quote?.quote_number} for ${job.property_address || 'a job'} was marked sent but the email to ${job.customer_email} FAILED (${channels.email?.error || 'unknown'}). The customer may not have received it — resend from the job.`, jobId)
    }

    return res.status(200).json({ ok: true, channels })
  } catch (e) {
    return res.status(500).json({ error: e.message, channels })
  }
}

async function sendWhatsApp({ contactId, job, quote, quoteUrl, reportUrl }) {
  const firstName = (job.customer_name || '').split(' ')[0] || 'there'
  try {
    // Quote template (document header = quote PDF)
    await sendMessage({
      type: 'WhatsApp',
      contactId,
      templateName: WA_TEMPLATE.quote,
      attachments: quoteUrl ? [quoteUrl] : [],
      templateData: [firstName, quote?.quote_number, fmtGBP(quote?.total_inc_vat),
        quote?.valid_until ? new Date(quote.valid_until).toLocaleDateString('en-GB') : ''],
    })
    // Report template (document header = report PDF)
    if (reportUrl) {
      await sendMessage({
        type: 'WhatsApp',
        contactId,
        templateName: WA_TEMPLATE.report,
        attachments: [reportUrl],
        templateData: [firstName, job.job_number],
      })
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e.message, note: 'WhatsApp template send to be verified once templates are approved' }
  }
}

function emailHtml(job, quote) {
  const validUntil = quote?.valid_until ? new Date(quote.valid_until).toLocaleDateString('en-GB') : ''
  return `<div style="font-family:Arial,sans-serif;color:#111;line-height:1.6">
  <p>Dear ${job.customer_name || 'Customer'},</p>
  <p>Thank you for having us carry out your damp and mould survey at ${job.property_address}.</p>
  <p>Please find attached your <strong>quotation${quote?.quote_number ? ` (${quote.quote_number})` : ''}</strong> and your full <strong>survey report</strong>, based on our surveyor's findings.</p>
  ${validUntil ? `<p>Your quote is valid until <strong>${validUntil}</strong>.</p>` : ''}
  <p>To accept this quotation or discuss the works, please call us on 01206 636442 or reply to this email.</p>
  <p>Kind regards,<br/>HUBB Group Property Care<br/>01206 636442<br/>propertycare@hubbgroupltd.co.uk</p>
  </div>`
}
