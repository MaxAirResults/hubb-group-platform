import Stripe from 'stripe'
import nodemailer from 'nodemailer'
import { admin } from '../lib/supabaseAdmin.js'
import { signatureHtml, signatureAttachments } from '../lib/signature.js'
import { isConfigured as xeroConfigured, canMarkPaid, markInvoicePaid, getInvoiceById } from '../lib/xero.js'
import { alertMax } from '../lib/alert.js'

export const maxDuration = 30
const BUCKET = 'survey-files'
const first = (n) => (n || '').split(' ')[0] || 'there'
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const html = (t) => `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;line-height:1.6;font-size:14px">${esc(t).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>`

// STRIPE WEBHOOK — survey fee paid → auto-release the report to the customer.
// Authenticity is verified by RE-FETCHING the session from Stripe with our
// secret key (only genuine sessions in our account resolve), so no webhook
// signing secret is required. Idempotent: a job is only released once.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()
  let event = req.body
  // With STRIPE_WEBHOOK_SECRET set, only events signed by Stripe are accepted.
  if (process.env.STRIPE_WEBHOOK_SECRET) {
    try {
      const raw = typeof req.body === 'string' ? req.body : (req.rawBody || JSON.stringify(req.body))
      event = new Stripe(process.env.STRIPE_SECRET_KEY).webhooks.constructEvent(raw, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET)
    } catch (e) { return res.status(400).json({ error: `Bad signature: ${e.message.slice(0, 80)}` }) }
  }
  if (event?.type !== 'checkout.session.completed') return res.status(200).json({ ignored: true })

  const sessionId = event?.data?.object?.id
  if (!sessionId || !process.env.STRIPE_SECRET_KEY) return res.status(200).json({ ignored: true })

  const sb = admin()
  let claimedSurveyJobId = null // set when we atomically claim a survey-fee payment; released if processing then fails
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['payment_link'] })
    if (session.payment_status !== 'paid') return res.status(200).json({ not_paid: true })

    const plinkId = typeof session.payment_link === 'string' ? session.payment_link : session.payment_link?.id
    const metaJobId = session.metadata?.jobId || session.payment_link?.metadata?.jobId
    const kind = session.metadata?.kind || session.payment_link?.metadata?.kind

    // ── Works payment (deposit / balance) — mark that Xero invoice paid. This
    // is a different flow from the survey fee: no report release. ──
    if (kind === 'deposit' || kind === 'balance') {
      const linkCol = kind === 'deposit' ? 'deposit_plink_id' : 'balance_plink_id'
      let wj = null
      if (plinkId) { const { data } = await sb.from('survey_jobs').select('*').eq(linkCol, plinkId).maybeSingle(); wj = data }
      if (!wj && metaJobId) { const { data } = await sb.from('survey_jobs').select('*').eq('id', metaJobId).maybeSingle(); wj = data }
      if (!wj) return res.status(200).json({ no_match: true })
      const paidCol = kind === 'deposit' ? 'deposit_paid_at' : 'balance_paid_at'
      // Atomic claim: only the invocation that flips *_paid_at from null wins.
      // Concurrent/duplicate deliveries of the same event get no row and stop,
      // so we never double-process (double Xero payment).
      const { data: claimed } = await sb.from('survey_jobs')
        .update({ [paidCol]: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', wj.id).is(paidCol, null).select().maybeSingle()
      if (!claimed) return res.status(200).json({ already: true })
      const invId = kind === 'deposit' ? wj.xero_deposit_invoice_id : wj.xero_balance_invoice_id
      const invNo = kind === 'deposit' ? wj.xero_deposit_invoice_number : wj.xero_balance_invoice_number
      const amount = Number(session.amount_total) / 100
      if (xeroConfigured() && canMarkPaid() && invId) {
        try {
          await markInvoicePaid({ invoiceId: invId, amount, reference: `Stripe ${sessionId}` })
          await sb.from('audit_log').insert({ job_id: wj.id, user_id: null, action: `xero_${kind}_invoice_paid`, detail: `${kind} invoice ${invNo || invId} marked paid (£${amount.toFixed(2)})` })
        } catch (xe) {
          await sb.from('audit_log').insert({ job_id: wj.id, user_id: null, action: `xero_${kind}_pay_failed`, detail: `Mark-paid failed: ${String(xe.message).slice(0, 180)}` })
          await alertMax(`Xero ${kind} not marked paid — ${wj.customer_name || 'job'}`, `The ${kind} for ${wj.property_address || 'a job'} was paid via Stripe but the Xero invoice (${invNo || invId}) could not be marked paid: ${String(xe.message).slice(0, 200)}. Mark it paid manually in Xero.`, wj.id)
        }
      }
      // Balance in: the works job is paid. The trigger mirrors the stage and stamps payment_received_at.
      if (kind === 'balance') {
        await sb.from('jobs').update({ status: 'paid' }).eq('pc_job_id', wj.id).not('status', 'in', '("lost")')
        await sb.from('audit_log').insert({ job_id: wj.id, user_id: null, action: 'works_paid', detail: `Balance received via Stripe (£${amount.toFixed(2)}); works marked paid` })
        try { const { onWorksPaid } = await import('../lib/worksDone.js'); await onWorksPaid(sb, { surveyJobId: wj.id, via: 'Stripe' }) } catch (e) { console.error('worksDone', e.message) }
      }
      return res.status(200).json({ ok: true, kind })
    }

    // ── Custom (free-form) invoice — mark its Xero invoice paid. No report
    // release, no job column; idempotent via the invoice's own Xero status. ──
    if (kind === 'custom') {
      const invId = session.metadata?.xeroInvoiceId || session.payment_link?.metadata?.xeroInvoiceId
      const invNo = session.metadata?.xeroInvoiceNumber || session.payment_link?.metadata?.xeroInvoiceNumber
      const amount = Number(session.amount_total) / 100
      if (xeroConfigured() && canMarkPaid() && invId) {
        try {
          const existing = await getInvoiceById(invId)
          if (existing && (existing.Status === 'PAID' || Number(existing.AmountDue) === 0)) return res.status(200).json({ already: true })
          await markInvoicePaid({ invoiceId: invId, amount, reference: `Stripe ${sessionId}` })
          await sb.from('audit_log').insert({ job_id: metaJobId || null, user_id: null, action: 'xero_custom_invoice_paid', detail: `Custom invoice ${invNo || invId} marked paid (£${amount.toFixed(2)})` })
        } catch (xe) {
          await sb.from('audit_log').insert({ job_id: metaJobId || null, user_id: null, action: 'xero_custom_pay_failed', detail: `Mark-paid failed: ${String(xe.message).slice(0, 180)}` })
          await alertMax('Xero custom invoice not marked paid', `A custom invoice (${invNo || invId}) was paid via Stripe but could not be marked paid in Xero: ${String(xe.message).slice(0, 200)}. Mark it paid manually.`, metaJobId || null)
        }
      }
      return res.status(200).json({ ok: true, kind: 'custom' })
    }

    let job = null
    if (plinkId) {
      const { data } = await sb.from('survey_jobs').select('*').eq('survey_fee_plink_id', plinkId).maybeSingle()
      job = data
    }
    if (!job && metaJobId) {
      const { data } = await sb.from('survey_jobs').select('*').eq('id', metaJobId).maybeSingle()
      job = data
    }
    if (!job) return res.status(200).json({ no_match: true })

    // Atomic claim of the survey-fee payment — wins the race against duplicate
    // deliveries. If the work below throws, the outer catch releases it (back to
    // null) so a Stripe retry re-runs; otherwise it stays claimed and retries skip.
    const { data: claimedJob } = await sb.from('survey_jobs')
      .update({ survey_fee_paid_at: new Date().toISOString() })
      .eq('id', job.id).is('survey_fee_paid_at', null).select().maybeSingle()
    if (!claimedJob) return res.status(200).json({ already_released: true })
    claimedSurveyJobId = job.id

    // Fetch the report PDF from the job's documents
    const { data: docs } = await sb.storage.from(BUCKET).list(`${job.id}/documents`)
    const reportFile = (docs || []).find((f) => f.name.startsWith('report-'))
    const attachments = []
    if (reportFile) {
      const { data: signed } = await sb.storage.from(BUCKET).createSignedUrl(`${job.id}/documents/${reportFile.name}`, 120)
      if (signed?.signedUrl) {
        const buf = Buffer.from(await (await fetch(signed.signedUrl)).arrayBuffer())
        const cust = (job.customer_name || 'Customer').replace(/[\\/:*?"<>|]+/g, '').trim()
        attachments.push({ filename: `${cust} - Survey Report.pdf`, content: buf, contentType: 'application/pdf' })
      }
    }

    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    })

    const body = attachments.length
      ? `Dear ${first(job.customer_name)},

Thank you for having us out to carry out your damp survey at ${job.property_address || 'your property'}.

Please find your full survey report attached. It sets out what we found on the day, the likely cause of the problem, and our professional recommendations to put it right. It is written to be suitable for your own records and, if required, for submission to insurers, a loss adjuster or your local authority.

If, after reviewing the report, you would like us to prepare a quotation for the recommended works, please reply to this email or call us and we will provide one. We only prepare a quotation on request.

If you have any questions regarding the findings, please do not hesitate to contact us.

Kind regards,`
      : `Dear ${first(job.customer_name)},

Thank you. We have received your payment, and your survey report will be sent to you shortly.

Kind regards,`

    await transporter.sendMail({
      from: `"HUBB Group Property Care" <${process.env.GMAIL_USER}>`,
      to: job.customer_email,
      subject: `Your damp survey report for ${job.property_address || 'your property'}`,
      text: body, html: html(body) + signatureHtml(),
      attachments: [...attachments, ...signatureAttachments()],
    })

    // The customer has paid, so we always record that. But only advance to
    // "report sent" if we actually attached + sent the report. If the PDF was
    // missing, keep the stage at survey_paid (so the office sees it still needs
    // sending) and alert Max immediately — a paid customer with no report is the
    // worst silent failure on the platform.
    await sb.from('survey_jobs').update({
      pipeline_stage: attachments.length ? 'report_sent' : 'survey_paid',
      updated_at: new Date().toISOString(),
    }).eq('id', job.id)
    if (!attachments.length) {
      await alertMax(
        `PAID but NO REPORT sent — ${job.customer_name || 'customer'}`,
        `${job.customer_name || 'A customer'} has PAID the survey fee for ${job.property_address || 'their property'} (${job.customer_email}), but the report PDF was not found, so it was NOT attached. Open the job, make sure the report has generated, and send it manually. Job ${job.job_number || job.id}.`,
        job.id
      )
    }

    // Mark the Xero survey-fee invoice paid (best-effort; never blocks the
    // report release). No-op if Xero is off or no invoice was raised.
    if (xeroConfigured() && canMarkPaid() && job.xero_survey_invoice_id) {
      try {
        await markInvoicePaid({ invoiceId: job.xero_survey_invoice_id, amount: Number(session.amount_total) / 100, reference: `Stripe ${sessionId}` })
        await sb.from('audit_log').insert({
          job_id: job.id, user_id: null, action: 'xero_invoice_paid',
          detail: `Xero invoice ${job.xero_survey_invoice_number || job.xero_survey_invoice_id} marked paid`,
        })
      } catch (xe) {
        await sb.from('audit_log').insert({
          job_id: job.id, user_id: null, action: 'xero_invoice_pay_failed',
          detail: `Xero invoice not marked paid: ${String(xe.message).slice(0, 180)}`,
        })
        await alertMax(`Xero invoice not marked paid — ${job.customer_name || 'job'}`, `Survey fee for ${job.property_address || 'a job'} was paid via Stripe but the Xero invoice could not be marked paid: ${String(xe.message).slice(0, 200)}. Mark it paid manually in Xero.`, job.id)
      }
    }
    await sb.from('audit_log').insert({
      job_id: job.id, user_id: null, action: 'report_released',
      detail: `Survey fee paid — report ${attachments.length ? 'sent' : 'pending (no PDF found)'} to ${job.customer_email}`,
    })

    return res.status(200).json({ ok: true, released: !!attachments.length })
  } catch (e) {
    // Release an in-flight survey-fee claim so a Stripe retry can re-run it
    // (we must not leave it marked paid when the report never went out).
    if (claimedSurveyJobId) {
      try { await sb.from('survey_jobs').update({ survey_fee_paid_at: null }).eq('id', claimedSurveyJobId) } catch { /* best effort */ }
    }
    // 500 → Stripe retries (transient). We only keep paid after a successful send.
    console.error('stripe-webhook error:', e.message)
    return res.status(500).json({ error: e.message })
  }
}
