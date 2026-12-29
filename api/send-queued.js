import nodemailer from 'nodemailer'
import { admin } from './_lib/supabaseAdmin.js'
import { ghlFor, ensureFields } from './_lib/ghl.js'
import { saveIntegration } from './_lib/integrations.js'
import { buildReportPdf, buildInvoicePdf, buildTimesheetPdf } from './_lib/pdf/build.js'
import { settleInvoice } from './_lib/payments.js'
import { signatureHtml, signatureAttachments } from './_lib/signature.js'
import { e164 } from './_lib/notify.js'

export const maxDuration = 60

// Delivers queued messages: WhatsApp through the division's GHL sub-account,
// email through the division's mailbox (Gmail app password in the division's
// email integration row, or GMAIL_USER/GMAIL_APP_PASSWORD env as fallback).
// Runs every minute (vercel.json) and can be called by hand. Each message is
// claimed atomically so a slow run can't double-send.
export default async function handler(req, res) {
  const ok = process.env.CRON_SECRET && (req.query?.secret === process.env.CRON_SECRET || req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`)
  if (!ok) return res.status(401).json({ error: 'Unauthorised' })
  const sb = admin()
  const { data: queued } = await sb.from('messages').select('*').eq('status', 'queued').order('at').limit(25)
  const results = []
  for (const m of queued || []) {
    const { data: claimed } = await sb.from('messages').update({ status: 'sending' }).eq('id', m.id).eq('status', 'queued').select('id')
    if (!claimed?.length) continue
    try {
      let provider_id = null
      const internal = /^(engineer_|alert|digest|timesheet)/.test(m.template || '')
      if (m.channel === 'sms' && internal) {
        // a text to one of the team: they are a contact in the sub-account too (found or created by mobile)
        const ghl = await ghlFor(m.division_id)
        const phone = e164(m.to_addr)
        if (!phone) throw new Error('No mobile number')
        const [first, ...rest] = String(m.subject || 'HUBB Team').split(' ')
        const c = await ghl.upsertContact({ phone, firstName: first, lastName: rest.join(' ') || undefined, tags: ['hubb-team'] })
        const contactId = c?.contact?.id || c?.id
        if (!contactId) throw new Error('Could not find or create the team contact in GHL')
        const r = await ghl.sendMessage({ type: 'SMS', contactId, message: m.body })
        provider_id = r?.messageId || null
      } else if (m.channel === 'whatsapp' || m.channel === 'sms') {
        const { data: job } = await sb.from('jobs').select('*').eq('id', m.job_id).maybeSingle()
        if (!job?.ghl_contact_id) throw new Error('No GHL contact on this job')
        const ghl = await ghlFor(m.division_id)
        if (m.channel === 'whatsapp') {
          // WhatsApp goes out as an approved template from a GHL workflow:
          // write the variables onto the contact, then add the trigger tag.
          const ids = await ensureFields(ghl, (config) => saveIntegration(m.division_id, 'ghl', { config }))
          const { data: inv } = await sb.from('invoices').select('number, total, payment_link').eq('job_id', m.job_id).neq('status', 'draft').order('raised_at', { ascending: false }).limit(1).maybeSingle()
          const { data: eng } = job.assigned_to ? await sb.from('profiles').select('full_name').eq('id', job.assigned_to).maybeSingle() : { data: null }
          const base = process.env.PUBLIC_APP_URL || 'https://hubb-group-platform.vercel.app'
          const values = { payment_link: inv?.payment_link ? `${base}${inv.payment_link}` : '', invoice_number: inv?.number || '', total: inv?.total != null ? `£${Number(inv.total).toFixed(2)}` : '',
            engineer: eng?.full_name || '', report_link: `${base}/doc/report/${job.id}`, job_number: job.job_number, address: `${job.address}, ${job.postcode}` }
          await ghl.setFields(job.ghl_contact_id, Object.entries(ids).map(([k, id]) => ({ id, value: values[k] ?? '' })))
          const tag = `${(ghl.config.tag_prefix || 'ld')}-${String(m.template).replace(/_/g, '-')}`
          await ghl.removeTag(job.ghl_contact_id, tag)
          await ghl.addTag(job.ghl_contact_id, tag)
          provider_id = `tag:${tag}`
        } else {
          const r = await ghl.sendMessage({ type: 'SMS', contactId: job.ghl_contact_id, message: m.body })
          provider_id = r?.messageId || null
        }
      } else if (m.channel === 'email') {
        if (!m.to_addr) throw new Error(internal ? 'No email address for this person' : 'No email address on this job')
        provider_id = await sendEmail(sb, m)
      }
      await sb.from('messages').update({ status: 'sent', provider_id }).eq('id', m.id)
      results.push({ id: m.id, ok: true })
    } catch (e) {
      await sb.from('messages').update({ status: 'failed', provider_id: String(e.message).slice(0, 200) }).eq('id', m.id)
      results.push({ id: m.id, error: e.message })
    }
  }
  const paid = await syncGhlInvoices(sb)
  return res.status(200).json({ ok: true, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => r.error), results, ghl_paid: paid })
}

// Invoices that went out through GHL Invoicing: ask GHL whether the customer
// has paid (card through the Pay now link, or recorded in GHL) and settle
// ours to match - pay released, report sent. A few open invoices a minute.
async function syncGhlInvoices(sb) {
  const { data: open } = await sb.from('invoices').select('*').eq('status', 'raised').not('ghl_invoice_id', 'is', null).order('ghl_checked_at', { ascending: true, nullsFirst: true }).limit(15)
  const settled = []
  const clients = {}
  for (const inv of open || []) {
    try {
      clients[inv.division_id] ||= await ghlFor(inv.division_id)
      const g = await clients[inv.division_id].invoice(inv.ghl_invoice_id)
      await sb.from('invoices').update({ ghl_checked_at: new Date().toISOString() }).eq('id', inv.id)
      const status = String(g?.status || g?.invoice?.status || '').toLowerCase()
      if (status && status !== inv.ghl_status) await sb.from('invoices').update({ ghl_status: status }).eq('id', inv.id)
      if (status === 'paid') { await settleInvoice(sb, inv, { via: 'ghl', byLabel: 'GHL' }); settled.push(inv.number) }
    } catch (e) { console.warn('ghl invoice sync', inv.number, e.message) }
  }
  return settled
}

async function sendEmail(sb, m) {
  const { data: row } = await sb.from('division_integrations').select('secret, external_id, external_name').eq('division_id', m.division_id).eq('provider', 'email').maybeSingle()
  const user = row?.external_id || process.env.GMAIL_USER
  const pass = row?.secret || process.env.GMAIL_APP_PASSWORD
  if (!user || !pass) throw new Error('Email is not connected for this division')
  const { data: d } = await sb.from('divisions').select('name, legal_entity, accent, company').eq('id', m.division_id).single()
  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } })
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;line-height:1.6;font-size:14px">${esc(m.body).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>${signatureHtml(d, user)}`
  const attachments = [...signatureAttachments(d)]
  if (m.template === 'report' && m.job_id) {
    const { bytes, filename } = await buildReportPdf(m.job_id)
    attachments.push({ filename, content: bytes, contentType: 'application/pdf' })
  }
  if (['invoice', 'payment_reminder'].includes(m.template) && m.job_id) {
    // the invoice this message is about: its number is in the subject/body
    const number = (`${m.subject || ''} ${m.body || ''}`.match(/INV-[A-Z]+-\d+/) || [])[0]
    const { bytes, filename } = await buildInvoicePdf({ job_id: m.job_id, number })
    attachments.push({ filename, content: bytes, contentType: 'application/pdf' })
  }
  if (m.template === 'timesheet') {
    // the timesheet this is about: its id is in the link in the body
    const id = (String(m.body || '').match(/ts=([0-9a-f-]{36})/) || [])[1]
    const { data: ts } = id ? await sb.from('timesheets').select('*').eq('id', id).maybeSingle() : { data: null }
    if (ts) { const { bytes, filename } = await buildTimesheetPdf(ts.division_id, ts.profile_id, ts.month); attachments.push({ filename, content: bytes, contentType: 'application/pdf' }) }
  }
  const info = await transporter.sendMail({ from: `"${row?.external_name || d.legal_entity}" <${user}>`, to: m.to_addr, subject: m.subject || d.legal_entity, text: m.body, html, attachments })
  return info.messageId
}
