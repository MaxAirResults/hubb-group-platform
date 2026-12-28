import { admin } from '../lib/supabaseAdmin.js'

// New bookings auto-assign to this surveyor, so they land straight on his phone
// without the office having to assign. Set to null so new bookings come in
// UNASSIGNED and the office picks the surveyor manually (now more than one on
// the road). Put an email back here to resume auto-assignment.
const AUTO_ASSIGN_SURVEYOR_EMAIL = null

// Public endpoint GHL calls when a survey is booked (Appointment Status trigger).
// Creates a job on the platform (status 'booked', unassigned) linked to the GHL
// contact/appointment. Auth: shared secret via ?secret= or x-webhook-secret.
//
// GHL's payload has THREE useful layers:
//   - top level         → contact standard fields (contact_id, first_name, …)
//   - body.calendar     → appointment object (appointmentId, ISO startTime, status)
//   - body.customData   → the key/value pairs mapped in the workflow's Webhook action
// We read all three, preferring the explicit customData mapping, then falling back.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const secret = req.query?.secret || req.headers['x-webhook-secret']
  if (!secret || secret !== process.env.PC_GHL_WEBHOOK_SECRET) {
    return res.status(401).json({ error: 'Unauthorised' })
  }

  // Diagnostic: log the raw payload so field mapping can be confirmed/adjusted.
  try { console.log('GHL_WEBHOOK_PAYLOAD', JSON.stringify(req.body)) } catch { /* ignore */ }

  const b = req.body || {}
  const cd = b.customData || {}
  const cal = b.calendar || {}

  const contactId = cd.contactId || b.contactId || b.contact_id || b.contact?.id || null
  const appointmentId =
    cd.appointmentId || cal.appointmentId || b.appointmentId || b.appointment_id || cal.id || null
  const firstName = (cd.firstName || b.firstName || b.first_name || '').trim()
  const lastName = (cd.lastName || b.lastName || b.last_name || '').trim()
  const customerName =
    (b.full_name || `${firstName} ${lastName}`.trim() || cal.title || 'New booking').trim()
  const email = cd.email || b.email || ''
  const phone = cd.phone || b.phone || ''
  const address =
    cd.address || b.full_address ||
    [b.address1, b.city].filter(Boolean).join(', ') || (cal.address || '').trim()
  const postcode = cd.postcode || b.postal_code || b.postcode || ''
  const notes = cd.notes || b.notes || ''

  // Prefer the ISO calendar.startTime (carries the date); customData.startTime is time-only.
  const { date: survey_date, time: survey_time } =
    parseDateTime(cal.startTime || b.startTime || b.start_time || cd.startTime)

  const sb = admin()
  try {
    // Idempotent: the Appointment Status trigger can fire again (confirmed, no-show…).
    // If this appointment already made a job, update it instead of duplicating.
    if (appointmentId) {
      const { data: existing } = await sb
        .from('survey_jobs').select('id').eq('ghl_appointment_id', appointmentId).maybeSingle()
      if (existing) {
        await sb.from('survey_jobs').update({
          customer_name: customerName, customer_email: email, customer_phone: phone,
          property_address: address, property_postcode: postcode,
          survey_date, survey_time, notes, ghl_contact_id: contactId,
          updated_at: new Date().toISOString(),
        }).eq('id', existing.id)
        return res.status(200).json({ ok: true, jobId: existing.id, updated: true })
      }
    }

    // Resolve the surveyor to auto-assign to (falls back to unassigned).
    let assignedSurveyorId = null
    if (AUTO_ASSIGN_SURVEYOR_EMAIL) {
      const { data: prof } = await sb
        .from('pc_profiles').select('id')
        .eq('email', AUTO_ASSIGN_SURVEYOR_EMAIL).eq('role', 'surveyor').maybeSingle()
      assignedSurveyorId = prof?.id || null
    }

    // Allocate a job number (service role sees all rows → correct max).
    // Numbers start at NUMBER_START (not 1) so the reference looks established.
    const NUMBER_START = 300
    const year = new Date().getFullYear()
    const { data: rows } = await sb.from('survey_jobs').select('job_number').like('job_number', `SRV-${year}-%`)
    let n = 1 + (rows || []).reduce((m, r) => {
      const mm = String(r.job_number).match(/(\d+)\s*$/); return mm ? Math.max(m, parseInt(mm[1], 10)) : m
    }, 0)
    if (n < NUMBER_START) n = NUMBER_START

    let job = null
    for (let attempt = 0; attempt < 50 && !job; attempt++, n++) {
      const { data: created, error } = await sb.from('survey_jobs').insert({
        job_number: `SRV-${year}-${String(n).padStart(4, '0')}`,
        status: 'booked',
        assigned_surveyor_id: assignedSurveyorId, // auto-assigned; office can change
        customer_name: customerName, customer_email: email, customer_phone: phone,
        property_address: address, property_postcode: postcode,
        survey_date, survey_time, notes,
        ghl_contact_id: contactId, ghl_appointment_id: appointmentId,
      }).select().single()
      if (!error) { job = created; break }
      if (!/duplicate|unique/i.test(error.message)) throw error // real error, not a number clash
    }
    if (!job) throw new Error('Could not allocate a job number')

    return res.status(200).json({ ok: true, jobId: job.id, jobNumber: job.job_number })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}

// Turn a GHL start time into an Europe/London date (YYYY-MM-DD) + time (HH:mm).
// GHL sends "2026-07-10T09:00:00" with NO offset but already in London wall-clock,
// so we take those components verbatim — running it through new Date() on a UTC
// server would shift 09:00 → 10:00 during BST. Handles offset ISO and "9:00 AM" too.
function parseDateTime(startTime) {
  if (!startTime) return { date: null, time: null }
  const s = String(startTime).trim()

  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (iso) {
    const hasTz = /[Zz]$|[+-]\d{2}:?\d{2}$/.test(s)
    if (!hasTz) return { date: `${iso[1]}-${iso[2]}-${iso[3]}`, time: `${iso[4]}:${iso[5]}` }
    return toLondon(new Date(s))
  }

  // Time-only, e.g. "9:00 AM" — no date available from this alone.
  const t = s.match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/)
  if (t) {
    let h = parseInt(t[1], 10)
    const ap = (t[3] || '').toLowerCase()
    if (ap === 'pm' && h < 12) h += 12
    if (ap === 'am' && h === 12) h = 0
    return { date: null, time: `${String(h).padStart(2, '0')}:${t[2]}` }
  }

  return toLondon(new Date(s))
}

function toLondon(d) {
  if (isNaN(d.getTime())) return { date: null, time: null }
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d)
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d)
  return { date, time }
}
