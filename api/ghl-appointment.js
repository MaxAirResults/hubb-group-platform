import { admin, requireUser } from './_lib/supabaseAdmin.js'
import { ghlFor, londonISO } from './_lib/ghl.js'
import { logActivity } from './_lib/jobs.js'

// The office booked a return visit or moved a job in the app: mirror it in
// GHL so the customer gets GHL's own confirmation WhatsApp and the calendar
// stays right. A return visit is a NEW appointment on the same contact (copied
// from the first one: calendar, length, owner); a move updates the existing
// one. The job then carries the appointment id GHL will call us back with.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const { job_id, date, time, mode } = req.body || {}
  if (!job_id || !date || !['return', 'move', 'create'].includes(mode)) return res.status(400).json({ error: 'job_id, date and mode (return|move|create) are required' })

  const sb = admin()
  const { data: job } = await sb.from('jobs').select('*').eq('id', job_id).maybeSingle()
  if (!job) return res.status(404).json({ error: 'Job not found' })
  const office = caller.profile?.is_group_owner || caller.memberships.some((m) => m.division_id === job.division_id && ['admin', 'manager'].includes(m.role))
  if (!office) return res.status(403).json({ error: 'Office only' })
  if (mode !== 'create' && !job.ghl_contact_id) return res.status(200).json({ ok: false, skipped: 'This job has no GHL contact (booked by hand) - nothing to mirror' })

  try {
    const ghl = await ghlFor(job.division_id)
    if (mode === 'create') {
      // A job booked by hand in the app: put the customer in GHL (found by
      // phone/email or created), write the job description on the contact,
      // then book the appointment so GHL sends its confirmation and the
      // invoice later goes through GHL Invoicing. The contact id is saved
      // before the appointment exists, so the webhook links rather than
      // duplicates when GHL calls back.
      if (job.ghl_contact_id && job.ghl_appointment_id) return res.status(200).json({ ok: false, skipped: 'Already in GHL' })
      const [firstName, ...rest] = String(job.customer_name || 'Customer').trim().split(' ')
      const c = job.ghl_contact_id ? { contact: { id: job.ghl_contact_id } } : await ghl.upsertContact({ firstName, lastName: rest.join(' ') || undefined, name: job.customer_name, ...(job.customer_phone ? { phone: job.customer_phone } : {}), ...(job.customer_email ? { email: job.customer_email } : {}),
        address1: job.address || undefined, postalCode: job.postcode || undefined, country: 'GB', source: 'HUBB app', tags: ['hubb-app-booking'] })
      const contactId = c?.contact?.id || c?.id
      if (!contactId) throw new Error('GHL did not return a contact')
      await sb.from('jobs').update({ ghl_contact_id: contactId, synced_at: new Date().toISOString() }).eq('id', job.id)
      if (job.reported) { try { await ghl.setFields(contactId, [{ id: (ghl.config.fields?.job_description || 'ssu6ocPY6EBLTYa48Txf'), value: job.reported }]) } catch (e) { console.warn('job description field', e.message) } }
      const cals = ghl.config.calendars || []
      const mine = job.assigned_to ? cals.find((x) => x.profile_id === job.assigned_to) : null
      const calendarId = mine?.id || cals.find((x) => x.booked)?.id || cals[0]?.id
      if (!calendarId) throw new Error('No GHL calendar configured for this division')
      const startTime = londonISO(date, time || '09:00'), endTime = londonISO(date, time || '09:00', 60)
      const created = await ghl.createAppointment({ calendarId, contactId, startTime, endTime, appointmentStatus: 'confirmed', ignoreDateRange: true, toNotify: true,
        ...(ghl.config.default_user_id ? { assignedUserId: ghl.config.default_user_id } : {}),
        title: `${job.customer_name} (${job.job_number})`, ...(job.address ? { address: `${job.address}, ${job.postcode}` } : {}) })
      const newId = created?.id || created?.event?.id || created?.appointment?.id || null
      if (newId) await sb.from('jobs').update({ ghl_appointment_id: newId, synced_at: new Date().toISOString() }).eq('id', job.id)
      await logActivity(job.id, job.division_id, 'System', `Customer added to GHL and appointment booked for ${date}, ${time || 'time TBC'} - GHL sends the confirmation; invoices will go through GHL Invoicing`)
      return res.status(200).json({ ok: true, contactId, appointmentId: newId })
    }
    // Copy the shape of the original appointment where we can.
    let orig = null
    if (job.ghl_appointment_id) { try { const r = await ghl.appointment(job.ghl_appointment_id); orig = r?.event || r?.appointment || r } catch { orig = null } }
    const calendarId = orig?.calendarId || (ghl.config.calendars || []).find((c) => c.booked)?.id || (ghl.config.calendars || [])[0]?.id
    if (!calendarId) throw new Error('No GHL calendar configured for this division')
    const minutes = orig?.startTime && orig?.endTime ? Math.max(15, Math.round((new Date(orig.endTime) - new Date(orig.startTime)) / 60000)) : 60
    const startTime = londonISO(date, time || '09:00')
    const endTime = londonISO(date, time || '09:00', minutes)

    if (mode === 'return') {
      const body = { calendarId, contactId: job.ghl_contact_id, startTime, endTime, appointmentStatus: 'confirmed', ignoreDateRange: true, toNotify: true,
        title: `${job.customer_name} - return visit (${job.job_number})`, ...(orig?.assignedUserId ? { assignedUserId: orig.assignedUserId } : {}), ...(job.address ? { address: `${job.address}, ${job.postcode}` } : {}) }
      const created = await ghl.createAppointment(body)
      const newId = created?.id || created?.event?.id || created?.appointment?.id || null
      if (newId) await sb.from('jobs').update({ ghl_appointment_id: newId, synced_at: new Date().toISOString() }).eq('id', job.id)
      await logActivity(job.id, job.division_id, 'System', `Return visit booked in GHL for ${date}, ${time || 'time TBC'} - GHL sends the customer the confirmation`)
      return res.status(200).json({ ok: true, appointmentId: newId })
    }
    if (!job.ghl_appointment_id) return res.status(200).json({ ok: false, skipped: 'No GHL appointment on this job to move' })
    await ghl.updateAppointment(job.ghl_appointment_id, { calendarId, startTime, endTime, ignoreDateRange: true, toNotify: true })
    await logActivity(job.id, job.division_id, 'System', `Moved in GHL to ${date}, ${time || 'time TBC'} to match`)
    return res.status(200).json({ ok: true, appointmentId: job.ghl_appointment_id })
  } catch (e) {
    await logActivity(job.id, job.division_id, 'System', `Could not ${mode === 'return' ? 'book the return visit' : mode === 'create' ? 'add the booking to GHL' : 'move the appointment'} in GHL (${String(e.message).slice(0, 120)}) - do it in GHL by hand`)
    return res.status(200).json({ ok: false, error: e.message })
  }
}
