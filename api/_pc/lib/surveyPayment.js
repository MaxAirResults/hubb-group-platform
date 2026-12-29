// Request the survey fee: create (or reuse) the per-job Stripe link, send it by
// WhatsApp via the "Survey Payment Request (app tag)" GHL workflow (approved
// report_ready_payment template, delivers open or closed) with email fallback,
// raise the Xero invoice, and stamp the job. Shared by the office endpoint and
// the WhatsApp agent so both use the SAME correct link that auto-releases the
// report on payment. Throws with a clear message the caller can relay.
import Stripe from 'stripe'
import nodemailer from 'nodemailer'
import { admin } from './supabaseAdmin.js'
import { signatureHtml, signatureAttachments } from './signature.js'
import { isConfigured as xeroConfigured, createSalesInvoice } from './xero.js'
import { setContactFields, addContactTag, removeContactTag } from './ghl.js'
import { FIELD, TAG_SURVEY_PAYMENT } from './ghlConfig.js'
import { alertMax } from './alert.js'

const STANDARD_FEE = 399
const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(Number(n) || 0)
const first = (n) => (n || '').split(' ')[0] || 'there'
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const htmlBody = (t) => `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;line-height:1.6;font-size:14px">${esc(t).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>`

export async function requestSurveyPayment(jobId) {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('Stripe is not configured.')
  const sb = admin()
  const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).maybeSingle()
  if (!job) throw new Error('Job not found')
  if (!job.customer_email && !job.ghl_contact_id) throw new Error('No email or WhatsApp contact on this job.')

  // Never ask a customer to pay for a report that has not been generated yet.
  const { data: reportDocs } = await sb.storage.from('survey-files').list(`${jobId}/documents`)
  if (!(reportDocs || []).some((f) => f.name.startsWith('report-'))) {
    throw new Error('The report PDF has not been generated yet. Open the job so the report builds, then request payment.')
  }

  // The fee: the standard £399 ex VAT unless the office set a different amount on the job.
  const feeEx = job.survey_fee_ex_vat != null ? Number(job.survey_fee_ex_vat) : STANDARD_FEE
  const feeInc = Math.round(feeEx * 120) / 100
  const FEE_INC = gbp(feeInc)
  if (feeEx <= 0) throw new Error('The survey fee on this job is zero. Mark the fee as paid instead of requesting payment.')

  // Create or reuse the per-job payment link.
  let link = job.survey_fee_link
  if (!link) {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    const standard = feeEx === STANDARD_FEE && process.env.STRIPE_SURVEY_PRICE_ID
    const pl = await stripe.paymentLinks.create({
      line_items: [standard ? { price: process.env.STRIPE_SURVEY_PRICE_ID, quantity: 1 } : { price_data: { currency: 'gbp', unit_amount: Math.round(feeInc * 100), product_data: { name: `Damp survey and report fee - ${job.property_address || job.job_number}` } }, quantity: 1 }],
      metadata: { jobId, job_number: job.job_number || '' },
      payment_intent_data: { metadata: { jobId, job_number: job.job_number || '' } },
    })
    link = pl.url
    await sb.from('survey_jobs').update({ survey_fee_link: link, survey_fee_plink_id: pl.id }).eq('id', jobId)
  }

  // WhatsApp via the GHL workflow (store link on the contact field, re-fire the tag),
  // email fallback when there is no GHL contact.
  let channel = 'email'
  if (job.ghl_contact_id) {
    try {
      await setContactFields(job.ghl_contact_id, [{ id: FIELD.surveyPaymentLink, value: link }])
      await removeContactTag(job.ghl_contact_id, TAG_SURVEY_PAYMENT)
      await addContactTag(job.ghl_contact_id, TAG_SURVEY_PAYMENT)
      channel = 'whatsapp'
    } catch { channel = 'email' }
  }

  if (channel === 'email') {
    if (!job.customer_email) throw new Error('No email on this job and the WhatsApp send failed.')
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) throw new Error('Email is not configured.')
    const body = `Dear ${first(job.customer_name)},

Your damp survey at ${job.property_address || 'your property'} has now been completed and your report is ready.

To release the report, we require payment of the survey fee of ${FEE_INC} (${gbp(feeEx)} plus VAT). Payment can be made securely using the link below:

${link}

Once payment has been received, your full report will be sent to you.

If you have any questions in the meantime, please contact us.

Kind regards,`
    const transporter = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } })
    await transporter.sendMail({ from: `"HUBB Group Property Care" <${process.env.GMAIL_USER}>`, to: job.customer_email, subject: `Your survey report is ready for ${job.property_address || 'your property'}`, text: body, html: htmlBody(body) + signatureHtml(), attachments: signatureAttachments() })
  }

  await sb.from('survey_jobs').update({ report_payment_requested_at: new Date().toISOString() }).eq('id', jobId)
  await sb.from('audit_log').insert({ job_id: jobId, user_id: null, action: 'report_payment_requested', detail: channel === 'whatsapp' ? `Report-ready + payment link sent by WhatsApp (GHL template) to ${job.customer_name}` : `Report-ready + payment request emailed to ${job.customer_email}` })

  // Raise the survey-fee Xero invoice (best-effort; never blocks the send).
  if (xeroConfigured() && !job.xero_survey_invoice_id) {
    try {
      const inv = await createSalesInvoice({ customerName: job.customer_name, customerEmail: job.customer_email, customerPhone: job.customer_phone, customerAddress: job.property_address, customerPostcode: job.property_postcode, reference: job.job_number || '', lineDescription: `Damp survey and report, ${job.property_address || 'property'}${job.survey_fee_note ? ` (${job.survey_fee_note})` : ''}`, amountExVat: feeEx, dueInDays: 7 })
      await sb.from('survey_jobs').update({ xero_survey_invoice_id: inv.invoiceId, xero_survey_invoice_number: inv.invoiceNumber }).eq('id', jobId)
      await sb.from('audit_log').insert({ job_id: jobId, user_id: null, action: 'xero_invoice_raised', detail: `Xero survey-fee invoice ${inv.invoiceNumber} raised (${FEE_INC} inc VAT)` })
    } catch (xe) {
      await sb.from('audit_log').insert({ job_id: jobId, user_id: null, action: 'xero_invoice_failed', detail: `Xero survey-fee invoice not raised: ${String(xe.message).slice(0, 180)}` })
      await alertMax(`Xero invoice not raised — ${job.customer_name || 'job'}`, `The survey-fee invoice for ${job.property_address || 'a job'} could not be raised: ${String(xe.message).slice(0, 200)}. The request still went out; raise it manually.`, jobId)
    }
  }

  return { link, channel, customerName: job.customer_name, feeInc }
}
