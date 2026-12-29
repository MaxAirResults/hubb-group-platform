import nodemailer from 'nodemailer'
import { admin, requireUser } from '../lib/supabaseAdmin.js'
import { signatureHtml, signatureAttachments } from '../lib/signature.js'
import { worksFromSurvey } from '../../_lib/worksFromSurvey.js'
import { moveFreeSurveyCard } from '../lib/freeSurveyCard.js'

export const maxDuration = 30
const BUCKET = 'survey-files'
const STAFF = ['admin', 'owner', 'manager']
const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(Number(n) || 0)
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const textToHtml = (t) => `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;line-height:1.6;font-size:14px">${esc(t).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>`
const safe = (s) => String(s || 'Customer').replace(/[\\/:*?"<>|]+/g, '').trim()
const mailer = () => nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } })

// The on-site quote generator's server side. Three actions on a quote:
//   submit  - ask the office to approve (emails the admins)
//   send    - email the PDF to the customer (the database refuses if approval or pricing is missing)
//   respond - record accepted / declined; accepted creates the works job on the board
// The surveyor on the job or any office person may call it.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const { quoteId, action, response } = req.body || {}
  const sb = admin()
  const isStaffCaller = STAFF.includes(caller.profile?.role)

  // Email a stored document (the survey sheet or order form PDF) to the customer.
  if (action === 'email-doc') {
    const { jobId, doc } = req.body || {}
    const label = { sheet: 'Survey sheet', order: 'Order form' }[doc]
    if (!jobId || !label) return res.status(400).json({ error: 'jobId and doc (sheet|order) are required' })
    const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).single()
    if (!job) return res.status(404).json({ error: 'Job not found' })
    if (!isStaffCaller && job.assigned_surveyor_id !== caller.user.id) return res.status(403).json({ error: 'Not your job' })
    const to = String(req.body.to || job.customer_email || '').trim()
    if (!to) return res.status(400).json({ error: 'The customer has no email address' })
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) return res.status(503).json({ error: 'Email sending is not connected' })
    const { data: docs } = await sb.storage.from(BUCKET).list(`${jobId}/documents`)
    const f = (docs || []).filter((d) => d.name.startsWith(`${doc}-`)).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))[0]
    if (!f) return res.status(400).json({ error: `No ${label.toLowerCase()} PDF saved yet` })
    const { data: file, error: fErr } = await sb.storage.from(BUCKET).download(`${jobId}/documents/${f.name}`)
    if (fErr || !file) return res.status(500).json({ error: 'Could not read the PDF' })
    const first = (job.customer_name || '').trim().split(/\s+/)[0] || 'there'
    const body = doc === 'sheet'
      ? `Dear ${first},\n\nThank you for having us out to ${job.property_address} today. Your copy of the survey sheet is attached: what we looked at, what we found and what we recommend.\n\nIf you have any questions, just reply to this email or call us on 01206 615212.\n\nKind regards,\nHUBB Group Property Care`
      : `Dear ${first},\n\nThank you for choosing HUBB Group Property Care. Your order form is attached, with the information for the customer, your right to cancel and our key terms on the second page. Please keep it.\n\nOur office will call you on the next working day to agree a start date.\n\nKind regards,\nHUBB Group Property Care`
    try {
      await mailer().sendMail({ from: `"HUBB Group Property Care" <${process.env.GMAIL_USER}>`, to, subject: `${label} - HUBB Group Property Care (${job.job_number})`, text: body, html: textToHtml(body) + signatureHtml(),
        attachments: [{ filename: `${safe(job.customer_name)} - ${label}.pdf`, content: Buffer.from(await file.arrayBuffer()), contentType: 'application/pdf' }, ...signatureAttachments()] })
    } catch (e) { return res.status(500).json({ error: e.message }) }
    if (to.toLowerCase() !== String(job.customer_email || '').toLowerCase()) await sb.from('survey_jobs').update({ customer_email: to }).eq('id', jobId)
    await sb.from('audit_log').insert({ job_id: jobId, user_id: caller.user.id, action: `${doc}_emailed`, detail: `${label} emailed to ${to}` })
    return res.status(200).json({ ok: true, to })
  }

  const { data: quote } = await sb.from('quotes').select('*').eq('id', quoteId).maybeSingle()
  if (!quote) return res.status(404).json({ error: 'Quote not found' })
  const { data: job } = await sb.from('survey_jobs').select('*').eq('id', quote.job_id).single()
  const isStaff = STAFF.includes(caller.profile?.role)
  if (!isStaff && job.assigned_surveyor_id !== caller.user.id) return res.status(403).json({ error: 'Not your job' })
  const { data: lines } = await sb.from('quote_lines').select('*').eq('quote_id', quote.id).order('sort_order')
  const now = new Date().toISOString()
  const appUrl = process.env.PUBLIC_APP_URL || `https://${req.headers.host}`
  const audit = (a, detail) => sb.from('audit_log').insert({ job_id: job.id, user_id: caller.user.id, action: a, detail })
  const clean = (m) => String(m || '').replace(/^.*?:\s*(?=[A-Z])/, '')

  try {
    if (action === 'submit') {
      if (quote.sent_to_customer_at || quote.customer_response) return res.status(400).json({ error: 'This quote has already gone to the customer' })
      if (!lines?.length) return res.status(400).json({ error: 'Add at least one item first' })
      const { error } = await sb.from('quotes').update({ submitted_for_approval_at: now, submitted_by: caller.user.id, rejected_at: null, rejection_reason: null }).eq('id', quote.id)
      if (error) return res.status(400).json({ error: clean(error.message) })
      await sb.from('survey_jobs').update({ status: 'quote_pending_approval', updated_at: now }).eq('id', job.id)
      await audit('quote_submitted', `${quote.quote_number} submitted for approval (${gbp(quote.total_inc_vat)} inc VAT)`)
      const { data: admins } = await sb.from('pc_profiles').select('email, full_name').in('role', ['admin', 'owner']).eq('active', true)
      if (admins?.length && process.env.GMAIL_USER) {
        const text = `${caller.profile?.full_name || 'A surveyor'} has a quote waiting for approval.\n\nCustomer: ${job.customer_name}\nAddress: ${job.property_address}, ${job.property_postcode}\nQuote: ${quote.quote_number} - ${gbp(quote.total_inc_vat)} inc VAT\n${(lines || []).some((l) => l.office_to_price) ? '\nSome lines are marked "Office to price" and need a price before it can go out.\n' : ''}\nOpen it: ${appUrl}/office/surveys/job/${job.id}`
        try { await mailer().sendMail({ from: `"HUBB Group Property Care" <${process.env.GMAIL_USER}>`, to: admins.map((a) => a.email).join(', '), subject: `Quote ${quote.quote_number} needs approval - ${job.customer_name}`, text }) } catch (e) { console.error('approval email', e.message) }
      }
      return res.status(200).json({ ok: true })
    }

    if (action === 'send') {
      if (quote.engine !== 'v2') return res.status(400).json({ error: 'Office-built quotes are sent from the job page' })
      const to = String(req.body.to || job.customer_email || '').trim()
      if (!to) return res.status(400).json({ error: 'The customer has no email address' })
      if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) return res.status(503).json({ error: 'Email sending is not connected' })
      const path = `${job.id}/documents/quote-${quote.quote_number}.pdf`
      const { data: file, error: fErr } = await sb.storage.from(BUCKET).download(path)
      if (fErr || !file) return res.status(400).json({ error: 'Preview the quote first so the PDF exists' })
      // The database guard enforces approval and "office to price" here.
      const { error } = await sb.from('quotes').update({ sent_to_customer_at: now, sent_by: caller.user.id }).eq('id', quote.id)
      if (error) return res.status(400).json({ error: clean(error.message) })
      const { data: fresh } = await sb.from('quotes').select('*').eq('id', quote.id).single()
      const first = (job.customer_name || '').trim().split(/\s+/)[0] || 'there'
      const body = `Dear ${first},\n\nThank you for having us out to ${job.property_address}. Your quotation ${quote.quote_number} is attached.\n\nTotal: ${gbp(fresh.total_inc_vat)} including VAT\nDeposit to book: ${gbp(fresh.deposit_amount)} (${Number(fresh.deposit_pct) || 20}%), with the balance on completion\nValid until: ${fmtDate(fresh.valid_until)}\n\nIf you would like to go ahead, or have any questions, just reply to this email or call us on 01206 615212.\n\nKind regards,\nHUBB Group Property Care`
      try {
        await mailer().sendMail({
          from: `"HUBB Group Property Care" <${process.env.GMAIL_USER}>`, to, subject: `Your quotation from HUBB Group Property Care (${quote.quote_number})`,
          text: body, html: textToHtml(body) + signatureHtml(),
          attachments: [{ filename: `${safe(job.customer_name)} - Quote ${quote.quote_number}.pdf`, content: Buffer.from(await file.arrayBuffer()), contentType: 'application/pdf' }, ...signatureAttachments()],
        })
      } catch (e) {
        await sb.from('quotes').update({ sent_to_customer_at: null, sent_by: null }).eq('id', quote.id)
        return res.status(500).json({ error: /Invalid login|Username and Password/i.test(e.message || '') ? 'Gmail rejected the login' : e.message })
      }
      await sb.from('survey_jobs').update({ status: 'quote_sent', pipeline_stage: 'quote_sent', updated_at: now }).eq('id', job.id)
      if (to.toLowerCase() !== String(job.customer_email || '').toLowerCase()) await sb.from('survey_jobs').update({ customer_email: to }).eq('id', job.id)
      await audit('quote_sent', `${quote.quote_number} emailed to ${to} (${gbp(fresh.total_inc_vat)} inc VAT)`)
      if (job.survey_type === 'free') { try { await moveFreeSurveyCard(job, 'sent', { value: fresh.total_inc_vat }) } catch (e) { console.error('GHL card', e.message) } }
      return res.status(200).json({ ok: true, valid_until: fresh.valid_until })
    }

    if (action === 'respond') {
      const r = response === 'accepted' || response === 'declined' ? response : null
      if (r && quote.engine !== 'v2' && !isStaff) return res.status(403).json({ error: 'Office-built quotes are marked from the job page' })
      // A verbal answer on site with no email: the quote is "issued" now, and the database
      // guard still refuses if approval or pricing is missing.
      const patch = { customer_response: r, customer_responded_at: r ? now : null }
      if (r && !quote.sent_to_customer_at) { patch.sent_to_customer_at = now; patch.sent_by = caller.user.id }
      const { error } = await sb.from('quotes').update(patch).eq('id', quote.id)
      if (error) return res.status(400).json({ error: clean(error.message) })
      const status = r === 'accepted' ? 'accepted' : r === 'declined' ? 'declined' : 'quote_sent'
      const stage = r === 'accepted' ? 'accepted' : r === 'declined' ? 'lost' : 'quote_sent'
      const closeFields = r === 'accepted' ? { close_outcome: 'won', close_next_at: null } : r === 'declined' ? { close_outcome: 'lost', lost_reason: req.body?.reason || 'other', close_next_at: null } : { close_outcome: null, lost_reason: null }
      await sb.from('survey_jobs').update({ status, pipeline_stage: stage, updated_at: now, ...closeFields }).eq('id', job.id)
      await audit('quote_response', r ? `${quote.quote_number} ${r} by the customer` : `${quote.quote_number} response cleared`)
      if (r) { try { await moveFreeSurveyCard({ ...job, ...closeFields }, r, { value: quote.total_inc_vat }) } catch (e) { console.error('GHL card', e.message) } }
      let works = null
      if (r === 'accepted') { try { works = await worksFromSurvey(sb, job.id, quote.id) } catch (e) { console.error('worksFromSurvey', e.message) } }
      return res.status(200).json({ ok: true, works })
    }

    return res.status(400).json({ error: 'Unknown action' })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}
