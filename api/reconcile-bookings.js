import { admin } from './_lib/supabaseAdmin.js'
import { ghlFor, parseDateTime } from './_lib/ghl.js'
import { logActivity } from './_lib/jobs.js'

export const maxDuration = 60

// Keeps every division's jobs in step with its GHL calendars so a reschedule
// or cancellation in GHL can never be silently missed. Runs on a schedule
// (vercel.json) and can be run by hand with ?dry=1. Only touches UPCOMING
// appointments and never a job that is already past on-site.
// Ported from hubb-survey-platform/api/reconcile-bookings.js, per division.
export default async function handler(req, res) {
  const ok = process.env.CRON_SECRET && (req.query?.secret === process.env.CRON_SECRET || req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`)
  if (!ok) return res.status(401).json({ error: 'Unauthorised' })
  const dry = req.query?.dry === '1'
  const sb = admin()
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
  const startMs = new Date(`${todayStr}T00:00:00Z`).getTime(), endMs = startMs + 45 * 86400000
  const changes = []

  const { data: divisions } = await sb.from('divisions').select('id, slug').eq('active', true)
  for (const d of divisions || []) {
    let ghl; try { ghl = await ghlFor(d.id) } catch { continue }
    const calendars = ghl.config.calendars || []
    if (!calendars.length) continue
    const { data: jobs } = await sb.from('jobs').select('id, job_number, customer_name, scheduled_date, scheduled_time, status, ghl_appointment_id, ghl_contact_id, reported').eq('division_id', d.id).not('ghl_appointment_id', 'is', null)
    // Booked before the office wrote the Job Description on the contact? Pick it up now.
    for (const j of (jobs || []).filter((x) => !x.reported && x.ghl_contact_id && x.status === 'booked')) {
      try {
        const cf = Object.fromEntries((((await ghl.contact(j.ghl_contact_id))?.contact?.customFields) || []).map((f) => [f.id, f.value]))
        const descIds = ghl.config.fields?.description_ids || ['ssu6ocPY6EBLTYa48Txf', 'wWTikughdtuIbxhhBa4J', 'qZ0PYB2H3C7g86UkZtID']
        const desc = String(descIds.map((id) => cf[id]).find(Boolean) || '').trim()
        if (desc) { changes.push({ kind: 'description', job: j.job_number }); if (!dry) { await sb.from('jobs').update({ reported: desc, updated_at: new Date().toISOString() }).eq('id', j.id); await logActivity(j.id, d.id, 'GHL', 'Job description picked up from the GHL contact') } }
      } catch { /* next hour */ }
    }
    const byAppt = Object.fromEntries((jobs || []).map((j) => [j.ghl_appointment_id, j]))
    // A continuing multi-day job owns its own next date; GHL's original slot no longer applies.
    const { data: visited } = await sb.from('visits').select('job_id').eq('division_id', d.id)
    const midway = new Set((visited || []).map((v) => v.job_id))
    for (const cal of calendars) {
      let evs = []
      try { evs = (await ghl.events(cal.id, startMs, endMs))?.events || [] } catch (e) { changes.push({ kind: 'calendar_error', division: d.slug, calendar: cal.name, detail: e.message }); continue }
      for (const e of evs) {
        const job = byAppt[e.id]; if (!job) continue
        if (!['booked'].includes(job.status) || midway.has(job.id)) continue   // never touch a job already under way
        const { date, time } = parseDateTime(e.startTime)
        if (!date || date < todayStr) continue
        const cancelled = (e.appointmentStatus || e.status || '').toLowerCase() === 'cancelled'
        if (cancelled) {
          changes.push({ kind: 'cancel', job: job.job_number, customer: job.customer_name })
          if (!dry) { await sb.from('jobs').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', job.id); await logActivity(job.id, d.id, 'GHL', 'Appointment cancelled in GHL - job cancelled by the reconciler') }
        } else if (date !== job.scheduled_date || time !== job.scheduled_time) {
          changes.push({ kind: 'move', job: job.job_number, from: `${job.scheduled_date} ${job.scheduled_time}`, to: `${date} ${time}` })
          if (!dry) { await sb.from('jobs').update({ scheduled_date: date, scheduled_time: time, updated_at: new Date().toISOString() }).eq('id', job.id); await logActivity(job.id, d.id, 'GHL', `Moved in GHL to ${date}, ${time}`) }
        }
      }
    }
  }
  return res.status(200).json({ ok: true, dry, changes })
}
