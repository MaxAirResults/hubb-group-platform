import { admin } from './_lib/supabaseAdmin.js'
import { divisionBySlug } from './_lib/integrations.js'
import { ghlFor, parseDateTime } from './_lib/ghl.js'
import { nextNumber, logActivity, queueMessage, notifyEngineer } from './_lib/jobs.js'

// GHL calls this when an appointment is booked (Appointment Status trigger in
// a GHL workflow). Creates the job as Booked, unassigned (or assigned, if the
// calendar is an engineer's own), carrying the GHL contact + appointment ids.
// Idempotent: the same appointment updates its job instead of duplicating.
//   POST /api/ghl-webhook?division=leak_detection&secret=<GHL_WEBHOOK_SECRET>
// Ported from hubb-survey-platform/api/ghl-webhook.js, per division.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const secret = req.query?.secret || req.headers['x-webhook-secret']
  if (!secret || secret !== process.env.GHL_WEBHOOK_SECRET) return res.status(401).json({ error: 'Unauthorised' })
  const division = await divisionBySlug(req.query?.division || 'leak_detection')
  if (!division) return res.status(400).json({ error: 'Unknown division' })

  try { console.log('GHL_WEBHOOK_PAYLOAD', JSON.stringify(req.body).slice(0, 4000)) } catch { /* ignore */ }
  const b = req.body || {}, cd = b.customData || {}, cal = b.calendar || {}
  const contactId = cd.contactId || b.contactId || b.contact_id || b.contact?.id || null
  const appointmentId = cd.appointmentId || cal.appointmentId || b.appointmentId || b.appointment_id || cal.id || null
  const customer_name = (b.full_name || `${(cd.firstName || b.first_name || '').trim()} ${(cd.lastName || b.last_name || '').trim()}`.trim() || cal.title || 'New booking').trim()
  const customer_email = cd.email || b.email || ''
  const customer_phone = cd.phone || b.phone || ''
  const address = cd.address || b.full_address || [b.address1, b.city].filter(Boolean).join(', ') || (cal.address || '').trim()
  const postcode = cd.postcode || b.postal_code || b.postcode || ''
  let reported = cd.notes || b.notes || cal.notes || ''
  const { date: scheduled_date, time: scheduled_time } = parseDateTime(cal.startTime || b.startTime || b.start_time || cd.startTime)

  // The office writes the job description on the GHL contact (custom field
  // "Job Description"). Read it from the contact directly so nothing has to be
  // re-typed or mapped in the workflow; fall back to the web-form fields.
  let contactFields = {}
  if (contactId) {
    try {
      const ghl = await ghlFor(division.id)
      const c = (await ghl.contact(contactId))?.contact || {}
      contactFields = c
      const cf = Object.fromEntries((c.customFields || []).map((f) => [f.id, f.value]))
      const descIds = ghl.config.fields?.description_ids || ['ssu6ocPY6EBLTYa48Txf', 'wWTikughdtuIbxhhBa4J', 'qZ0PYB2H3C7g86UkZtID']
      const desc = descIds.map((id) => cf[id]).find(Boolean) || ''
      if (desc && !reported) reported = String(desc).trim()
      else if (desc && reported && !reported.includes(String(desc).trim())) reported = `${String(desc).trim()}\n\n${reported}`
    } catch (e) { console.warn('contact lookup failed', e.message) }
  }
  const customer_email2 = customer_email || contactFields.email || ''
  const customer_phone2 = customer_phone || contactFields.phone || ''
  const calendarId = cal.calendarId || cd.calendarId || null
  const status = String(cal.status || cal.appointmentStatus || '').toLowerCase()

  const sb = admin()
  try {
    // An engineer's own calendar? Then the job is theirs from the start.
    // config.calendars = [{ id, name, profile_id? }] on the division's GHL row.
    let assigned_to = null
    const { data: ghl } = await sb.from('division_integrations').select('config').eq('division_id', division.id).eq('provider', 'ghl').maybeSingle()
    const calCfg = (ghl?.config?.calendars || []).find((c) => c.id === calendarId)
    if (calCfg?.profile_id) assigned_to = calCfg.profile_id

    if (appointmentId) {
      const { data: existing } = await sb.from('jobs').select('*').eq('ghl_appointment_id', appointmentId).maybeSingle()
      if (existing) {
        const patch = { customer_name, customer_email: customer_email2, customer_phone: customer_phone2, address: address || existing.address, postcode: postcode || existing.postcode,
          reported: reported || existing.reported, ghl_contact_id: contactId || existing.ghl_contact_id, synced_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        const { count: days } = await sb.from('visits').select('id', { count: 'exact', head: true }).eq('job_id', existing.id)
        if (scheduled_date && !days) { patch.scheduled_date = scheduled_date; patch.scheduled_time = scheduled_time }
        if (status === 'cancelled' && !['invoiced', 'paid', 'report_sent'].includes(existing.status)) patch.status = 'cancelled'
        // moved onto an engineer's own calendar: that engineer has the job
        if (calCfg?.profile_id && !existing.assigned_to && ['booked', 'on_site'].includes(existing.status)) patch.assigned_to = calCfg.profile_id
        await sb.from('jobs').update(patch).eq('id', existing.id)
        if (patch.assigned_to) { await logActivity(existing.id, division.id, 'GHL', `Moved onto ${calCfg.name} in GHL - assigned automatically`); await notifyEngineer({ ...existing, ...patch }, division, patch.assigned_to, 'assigned') }
        if (patch.status === 'cancelled') { await logActivity(existing.id, division.id, 'GHL', 'Appointment cancelled in GHL'); for (const pid of [existing.assigned_to, existing.helper_id]) await notifyEngineer({ ...existing, ...patch }, division, pid, 'cancelled') }
        else if (patch.scheduled_date && (scheduled_date !== existing.scheduled_date || scheduled_time !== existing.scheduled_time) && existing.assigned_to && !patch.assigned_to) await notifyEngineer({ ...existing, ...patch }, division, existing.assigned_to, 'moved')
        else if (patch.scheduled_date && (scheduled_date !== existing.scheduled_date || scheduled_time !== existing.scheduled_time)) await logActivity(existing.id, division.id, 'GHL', `Moved in GHL to ${scheduled_date}, ${scheduled_time}`)
        return res.status(200).json({ ok: true, jobId: existing.id, updated: true })
      }
    }
    if (status === 'cancelled') return res.status(200).json({ ignored: 'cancelled before it existed' })
    // Another appointment for a customer whose job is still open is a return
    // visit (booked from the app, or straight into GHL): it belongs to that job,
    // not a new one. The job takes the new date once its current one has passed
    // (or the engineer asked for the return), so it shows up on the right day.
    if (contactId) {
      const { data: open } = await sb.from('jobs').select('id, status, return_requested, scheduled_date, assigned_to, ghl_appointment_id').eq('division_id', division.id).eq('ghl_contact_id', contactId).in('status', ['booked', 'on_site']).order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (open) {
        const today = new Date().toISOString().slice(0, 10)
        const patch = { ghl_appointment_id: appointmentId || open.ghl_appointment_id, synced_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        if (scheduled_date && (open.return_requested || !open.scheduled_date || open.scheduled_date <= today || scheduled_date < open.scheduled_date)) Object.assign(patch, { scheduled_date, scheduled_time, return_requested: false, return_date: null, return_time: null })
        if (assigned_to && !open.assigned_to) patch.assigned_to = assigned_to
        await sb.from('jobs').update(patch).eq('id', open.id)
        const sameSlot = scheduled_date === open.scheduled_date && (!scheduled_time || scheduled_time === open.scheduled_time)
        await logActivity(open.id, division.id, 'GHL', sameSlot ? 'GHL appointment linked to this job' : `Return visit ${scheduled_date ? `for ${scheduled_date}, ${scheduled_time} ` : ''}booked in GHL - linked to this job${patch.assigned_to ? `, assigned ${calCfg?.name || ''}`.trimEnd() : ''}`)
        if (patch.scheduled_date && !sameSlot) { const { data: full } = await sb.from('jobs').select('*').eq('id', open.id).single(); for (const pid of [full?.assigned_to, full?.helper_id]) await notifyEngineer(full, division, pid, 'return') }
        return res.status(200).json({ ok: true, jobId: open.id, linkedReturn: true })
      }
    }

    const job_number = await nextNumber(division.id, 'job')
    const { data: job, error } = await sb.from('jobs').insert({
      division_id: division.id, job_number, status: 'booked', assigned_to, source: cd.source || 'GHL',
      customer_name, customer_email: customer_email2, customer_phone: customer_phone2, address: address || '(address to confirm)', postcode: postcode || '',
      reported, scheduled_date, scheduled_time, ghl_contact_id: contactId, ghl_appointment_id: appointmentId, synced_at: new Date().toISOString(),
    }).select().single()
    if (error) throw error
    await logActivity(job.id, division.id, 'GHL', `Booked in GHL for ${scheduled_date || 'date TBC'}, ${scheduled_time || 'time TBC'} - synced to the platform`)
    if (assigned_to) { await logActivity(job.id, division.id, 'GHL', `Booked on ${calCfg.name} - assigned automatically`); await notifyEngineer(job, division, assigned_to, 'assigned') }
    await queueMessage(job, division, 'booking_confirmed')
    return res.status(200).json({ ok: true, jobId: job.id, jobNumber: job.job_number })
  } catch (e) {
    console.error('ghl-webhook', e)
    return res.status(500).json({ error: e.message })
  }
}
