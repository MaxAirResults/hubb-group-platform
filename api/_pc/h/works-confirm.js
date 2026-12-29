import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { sendBrandedEmail } from '../lib/email.js'
import { raiseWorksInvoice } from '../lib/invoicing.js'
import { sendMessage, whatsappWindowOpen } from '../lib/ghl.js'
import { buildWorksBooking } from '../../../src/pc/lib/bookingEmail.js'

// Lewis books a start date on a remedial works job: the customer gets the standard
// HUBB booking confirmation (dates, what to expect, deposit link if still owed).
// A later move sends a short "new date" note instead. Body: { jobId (works job), moved }
const fmt = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const profile = await requireStaff(req.headers.authorization)
    const { jobId, moved } = req.body || {}
    const sb = admin()
    const { data: wj } = await sb.from('jobs').select('*').eq('id', jobId).single()
    if (!wj?.pc_job_id) return res.status(400).json({ error: 'Not a works job from a survey' })
    const { data: job } = await sb.from('survey_jobs').select('*').eq('id', wj.pc_job_id).single()
    const { data: quotes } = await sb.from('quotes').select('*').eq('job_id', job.id).order('created_at', { ascending: false })
    const quote = (quotes || []).find((q) => q.customer_response === 'accepted') || (quotes || []).find((q) => q.sent_to_customer_at) || (quotes || [])[0]
    if (!quote) return res.status(400).json({ error: 'No quote on this job' })
    if (!wj.scheduled_date) return res.status(400).json({ error: 'No start date yet' })
    const { data: owner } = wj.assigned_to ? await sb.from('pc_profiles').select('full_name').eq('id', wj.assigned_to).maybeSingle() : { data: null }

    let body, subject
    if (moved) {
      subject = `New start date for your works - HUBB Group Property Care [${quote.quote_number}]`
      body = `Hi ${(job.customer_name || '').split(' ')[0] || 'there'},\n\nA quick note to confirm the new start date for your works at ${job.property_address}: ${fmt(wj.scheduled_date)}${wj.scheduled_time ? `, arriving around ${wj.scheduled_time}` : ''}${wj.works_days > 1 ? `, for ${wj.works_days} days` : ''}.\n\nEverything else stays as confirmed. If that date no longer suits, reply to this email or call the office on 01206 636442 and we will move it.\n\nKind regards,\nHUBB Group Property Care`
    } else {
      // Deposit link only if the deposit is still owed (not taken on the doorstep or already paid)
      let link = null
      if (!job.deposit_paid_at) {
        link = job.deposit_stripe_link || null
        if (!link) { try { const r = await raiseWorksInvoice({ jobId: job.id, kind: 'deposit' }); link = r.link || null } catch (e) { await sb.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'deposit_link_failed', detail: `Could not raise the deposit for the booking confirmation: ${String(e.message).slice(0, 160)}` }) } }
      }
      subject = `Your works booking - HUBB Group Property Care [${quote.quote_number}]`
      body = buildWorksBooking({ job, quote, link, opts: { startDate: wj.scheduled_date, startTime: wj.scheduled_time || undefined, durationDays: wj.works_days || undefined, contact: owner?.full_name || undefined } })
      if (!link) body = body.replace(/1\. Pay the deposit[^\n]*\n(?:[^\n]*\n)*?\s*\n/, '').replace(/\n\s*\n\s*\n/g, '\n\n')
    }
    let sent = null
    if (job.customer_email) { await sendBrandedEmail({ to: job.customer_email, subject, body, jobId: job.id }); sent = 'email' }
    else if (job.ghl_contact_id && await whatsappWindowOpen(job.ghl_contact_id)) { await sendMessage({ type: 'WhatsApp', contactId: job.ghl_contact_id, message: body }); sent = 'whatsapp' }
    await sb.from('audit_log').insert({ job_id: job.id, user_id: profile.id, action: moved ? 'booking_moved_sent' : 'booking_confirmation_sent', detail: sent ? `${moved ? 'New start date' : 'Works booking confirmation'} sent by ${sent} for ${fmt(wj.scheduled_date)}` : `Could not send the ${moved ? 'new date' : 'booking confirmation'}: no email and no open WhatsApp window - tell the customer by phone` })
    if (!sent) { const { data: staff } = await sb.from('pc_profiles').select('id').in('role', ['admin', 'owner', 'manager']); if (staff?.length) await sb.from('notifications').insert(staff.map((s) => ({ user_id: s.id, job_id: job.id, type: 'alert', message: `📞 ${job.customer_name}: works booked for ${fmt(wj.scheduled_date)} but no email on file - please phone them` }))) }
    return res.status(200).json({ ok: true, sent })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
