import { admin, requireUser } from './_lib/supabaseAdmin.js'
import { ghlFor } from './_lib/ghl.js'
import { alertOwner, logActivity } from './_lib/jobs.js'
import { invoiceDefaults, buildInvoiceBody, sendAction } from './_lib/ghlInvoice.js'

export const maxDuration = 60

// The division invoices through GHL Invoicing. POST {invoice_id, action}:
//   send            create the invoice in GHL (once) and send it by email/text
//   resend          send the existing GHL invoice again (a reminder)
//   record_payment  the customer paid the engineer (card machine) or by bank
//                   transfer and it was marked paid in the app: tell GHL,
//                   {mode: 'card'|'bank_transfer'|'cash'|'other'}
// Caller: office of the division, or the engineer on the job. A job with no
// GHL contact yet (booked by hand) gets one created first - every invoice
// the customer sees comes from GHL.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const { invoice_id, action = 'send', mode } = req.body || {}
  if (!invoice_id || !['send', 'resend', 'record_payment'].includes(action)) return res.status(400).json({ error: 'invoice_id and action (send|resend|record_payment) are required' })

  const sb = admin()
  const { data: inv } = await sb.from('invoices').select('*').eq('id', invoice_id).maybeSingle()
  if (!inv) return res.status(404).json({ error: 'Invoice not found' })
  const { data: job } = await sb.from('jobs').select('*').eq('id', inv.job_id).maybeSingle()
  const { data: division } = await sb.from('divisions').select('*').eq('id', inv.division_id).maybeSingle()
  if (!job || !division) return res.status(404).json({ error: 'Job not found' })
  // Test jobs (source 'Test') never reach GHL: no contact, no invoice, nothing sent to anyone.
  if (job.source === 'Test') return res.status(200).json({ ok: false, skipped: 'test job - not sent to GHL' })
  const office = caller.profile?.is_group_owner || caller.memberships.some((m) => m.division_id === job.division_id && ['admin', 'manager'].includes(m.role))
  const onJob = [job.assigned_to, job.helper_id].includes(caller.user.id)
  if (!office && !onJob) return res.status(403).json({ error: 'Not your job' })
  const who = caller.profile?.full_name || 'Office'

  try {
    const ghl = await ghlFor(job.division_id)
    // every invoice goes out from GHL: a job that never reached GHL (booked by
    // hand, no date yet) gets its contact created here first
    if (!job.ghl_contact_id) {
      if (action === 'record_payment') return res.status(200).json({ ok: false, skipped: 'Not a GHL invoice' })
      const [firstName, ...rest] = String(job.customer_name || 'Customer').trim().split(' ')
      const c = await ghl.upsertContact({ firstName, lastName: rest.join(' ') || undefined, name: job.customer_name, ...(job.customer_phone ? { phone: job.customer_phone } : {}), ...(job.customer_email ? { email: job.customer_email } : {}),
        address1: job.address || undefined, postalCode: job.postcode || undefined, country: 'GB', source: 'HUBB app', tags: ['hubb-app-booking'] })
      const contactId = c?.contact?.id || c?.id
      if (!contactId) throw new Error('GHL did not return a contact')
      await sb.from('jobs').update({ ghl_contact_id: contactId, synced_at: new Date().toISOString() }).eq('id', job.id)
      job.ghl_contact_id = contactId
      await logActivity(job.id, job.division_id, 'System', 'Customer added to GHL so the invoice can be sent from there')
    }
    if (action === 'record_payment') {
      if (!inv.ghl_invoice_id) return res.status(200).json({ ok: false, skipped: 'Not a GHL invoice' })
      const m = ['card', 'bank_transfer', 'cash', 'cheque', 'other'].includes(mode) ? mode : 'other'
      const body = { mode: m, notes: `Marked paid in the HUBB app by ${who}${m === 'card' ? ' (card machine)' : ''}`, amount: Number(inv.total || 0) }
      try { await ghl.recordInvoicePayment(inv.ghl_invoice_id, body) } catch { await ghl.recordInvoicePayment(inv.ghl_invoice_id, { ...body, mode: 'other' }) }
      await sb.from('invoices').update({ ghl_status: 'paid' }).eq('id', inv.id)
      await logActivity(job.id, job.division_id, 'System', `GHL invoice ${inv.ghl_invoice_number || ''} marked paid to match`.replace('  ', ' '))
      return res.status(200).json({ ok: true })
    }

    const defaults = await invoiceDefaults(ghl, job.division_id)
    let contact = null
    try { contact = (await ghl.contact(job.ghl_contact_id))?.contact || null } catch { contact = null }
    let ghlId = inv.ghl_invoice_id, ghlNumber = inv.ghl_invoice_number
    const body = buildInvoiceBody({ defaults, division, job, invoice: inv, contact })
    if (!ghlId || action === 'send' && !ghlId) {
      const created = await ghl.createInvoice(body)
      ghlId = created?._id || created?.id || created?.invoice?._id
      ghlNumber = created?.invoiceNumber || created?.invoice?.invoiceNumber || null
      if (!ghlId) throw new Error('GHL did not return an invoice id')
      await sb.from('invoices').update({ ghl_invoice_id: ghlId, ghl_invoice_number: ghlNumber, ghl_status: 'draft' }).eq('id', inv.id)
    } else if (action === 'send') {
      // the sheet was amended after the invoice went out: GHL's copy must match ours before it goes again
      try { await ghl.updateInvoice(ghlId, body) } catch (e) {
        await logActivity(job.id, job.division_id, 'System', `Invoice ${inv.number} changed but GHL would not update ${ghlNumber || ghlId} (${String(e.message).slice(0, 120)}) - amend it in GHL by hand, then send it from there`)
        await alertOwner(job.division_id, `GHL invoice needs amending by hand - ${job.customer_name} ${inv.number}`, `${inv.number} for ${job.customer_name} (${job.job_number}) was amended in the app (total now £${Number(inv.total || 0).toFixed(2)}) but GHL would not take the change for ${ghlNumber || ghlId}.\n\nGHL said: ${String(e.message).slice(0, 300)}\n\nAmend it in GHL by hand and send it from there: https://hubb-group-platform.vercel.app/office/job/${job.id}`, job.id)
        return res.status(200).json({ ok: false, error: 'GHL would not update the invoice' })
      }
    }
    const how = sendAction(body)
    const from = ghl.config.invoice_from || defaults.from || undefined
    const userId = ghl.config.invoice_user_id || defaults.user_id
    if (!userId) throw new Error('No GHL user to send invoices as (set invoice_user_id on the GHL integration)')
    await ghl.sendInvoice(ghlId, { userId, action: how, ...(from ? { sentFrom: from } : {}) })
    await sb.from('invoices').update({ ghl_sent_at: new Date().toISOString(), ghl_status: 'sent' }).eq('id', inv.id)
    const viaText = { sms_and_email: 'by email and text', email: 'by email', sms: 'by text', send_manually: '- no email or mobile on the contact, send it from GHL by hand' }[how]
    await logActivity(job.id, job.division_id, 'System', `${action === 'resend' ? 'Reminder: invoice' : 'Invoice'} ${inv.number} sent from GHL as ${ghlNumber || ghlId} ${viaText}${action === 'resend' ? ` - asked by ${who}` : ''}`)
    return res.status(200).json({ ok: true, ghl_invoice_id: ghlId, ghl_invoice_number: ghlNumber, sent: how })
  } catch (e) {
    await logActivity(job.id, job.division_id, 'System', `Could not ${action === 'record_payment' ? 'record the payment' : 'send invoice ' + (inv.number || '')} in GHL (${String(e.message).slice(0, 140)}) - do it in GHL by hand`)
    await alertOwner(job.division_id, `GHL ${action === 'record_payment' ? 'payment not recorded' : 'invoice not sent'} - ${job.customer_name} ${inv.number || ''}`, `The app could not ${action === 'record_payment' ? 'record the payment' : 'send the invoice'} in GHL for ${job.customer_name} (${job.job_number}, ${inv.number || 'no number'}).\n\nGHL said: ${String(e.message).slice(0, 300)}\n\nDo it in GHL by hand, then mark it in the app if needed: https://hubb-group-platform.vercel.app/office/job/${job.id}`, job.id)
    return res.status(200).json({ ok: false, error: e.message })
  }
}
