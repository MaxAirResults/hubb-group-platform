import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { ghl, ghlLocationId } from '../lib/ghl.js'
import { profileIdForGhlUser } from '../lib/ghlUsers.js'
import { parseApptDateTime } from '../lib/ghlTime.js'
import { SURVEY_CALENDARS, FREE_ONLY_UNTIL_CUTOVER } from '../lib/ghlConfig.js'
import { alertMax } from '../lib/alert.js'

export const maxDuration = 60

// Keeps the app's survey_jobs in step with the GHL survey calendars, so a
// booking, reschedule or cancellation can never be silently missed (the cause
// of the Justine no-show). Runs on a schedule (Vercel cron) and can be run
// manually. GHL is the source of truth for the schedule; this mirrors it.
//
// Safety: only touches UPCOMING appointments (today onwards) — a past, stale
// appointment can never overwrite a future app date. Never touches a job that
// is already survey_complete or cancelled. ?dry=1 reports without changing.
export default async function handler(req, res) {
  // Auth: Vercel cron secret, or a signed-in staff member for a manual run.
  const cronOk = process.env.CRON_SECRET && (req.query?.secret === process.env.CRON_SECRET || req.headers['x-cron-secret'] === process.env.CRON_SECRET || req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`)
  if (!cronOk) {
    try { await requireStaff(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  }
  const dry = req.query?.dry === '1' || req.query?.dry === 'true'

  const sb = admin()
  const loc = ghlLocationId()
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const startMs = new Date(`${todayStr}T00:00:00Z`).getTime()
  const endMs = startMs + 45 * 86400000

  const changes = []
  try {
    // App jobs that carry a GHL appointment id, indexed.
    const { data: jobs } = await sb.from('survey_jobs').select('id, job_number, customer_name, survey_date, survey_time, status, pipeline_stage, ghl_appointment_id').not('ghl_appointment_id', 'is', null)
    const byAppt = Object.fromEntries((jobs || []).map((j) => [j.ghl_appointment_id, j]))

    const calendars = FREE_ONLY_UNTIL_CUTOVER ? SURVEY_CALENDARS.filter((c) => c.survey_type === 'free') : SURVEY_CALENDARS
    for (const cal of calendars) {
      let evs = []
      try {
        const r = await ghl(`/calendars/events?locationId=${loc}&calendarId=${cal.id}&startTime=${startMs}&endTime=${endMs}`)
        evs = r?.events || []
      } catch (e) { changes.push({ kind: 'calendar_error', calendar: cal.name, detail: e.message }); continue }

      for (const e of evs) {
        const appt = e.id
        const status = (e.appointmentStatus || e.status || '').toLowerCase()
        const { date, time } = parseApptDateTime(e.startTime)
        if (!date) continue
        if (date < todayStr) continue // only upcoming — never revert the past
        const job = byAppt[appt]
        const cancelled = status === 'cancelled'

        if (cancelled) {
          if (job && job.status !== 'cancelled') {
            changes.push({ kind: 'cancel', job: job.job_number, customer: job.customer_name, when: `${date} ${time}` })
            if (!dry) {
              await sb.from('survey_jobs').update({ status: 'cancelled', pipeline_stage: 'lost', updated_at: new Date().toISOString() }).eq('id', job.id)
              await sb.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'reconcile_cancelled', detail: `Appointment cancelled in GHL — job marked cancelled by reconciler` })
            }
          }
          continue
        }

        if (!job) {
          // Booking in GHL with no app job — create it (unassigned; office assigns).
          changes.push({ kind: 'missing_job', customer: e.title || '(unknown)', when: `${date} ${time}`, calendar: cal.name, appt })
          if (!dry) await createJobFromEvent(sb, e, date, time, cal)
          continue
        }

        // Existing job: skip completed/cancelled; otherwise fix a date/time drift.
        if (job.status === 'survey_complete' || job.status === 'cancelled') continue
        const jTime = (job.survey_time || '').slice(0, 5)
        if (job.survey_date !== date || jTime !== time) {
          changes.push({ kind: 'date_fix', job: job.job_number, customer: job.customer_name, from: `${job.survey_date || '-'} ${jTime || ''}`, to: `${date} ${time}` })
          if (!dry) {
            await sb.from('survey_jobs').update({ survey_date: date, survey_time: time, updated_at: new Date().toISOString() }).eq('id', job.id)
            await sb.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'reconcile_date_fix', detail: `Survey date corrected from GHL: ${job.survey_date} ${jTime} -> ${date} ${time}` })
          }
        }
      }
    }

    // Alert Max about anything that needed changing (not on a clean dry run with nothing).
    if (!dry && changes.length) {
      const lines = changes.map((c) => {
        if (c.kind === 'date_fix') return `• Date corrected: ${c.customer} (${c.job}) ${c.from} -> ${c.to}`
        if (c.kind === 'missing_job') return `• NEW booking — job created: ${c.customer} ${c.when} [${c.calendar}]`
        if (c.kind === 'cancel') return `• Cancelled in GHL — marked cancelled: ${c.customer} (${c.job}) ${c.when}`
        return `• ${c.kind}: ${c.detail || ''}`
      })
      await alertMax('Booking sync corrected a survey booking', `The booking reconciler just fixed the following so they show correctly for the surveyor:\n\n${lines.join('\n')}`, null)
    }

    // Keep GHL cards in step with jobs touched in the last 2 hours (stage, owner, value, tags).
    let mirrored = []
    if (!dry) { try { const { mirrorRecent } = await import('../lib/ghlMirror.js'); mirrored = (await mirrorRecent({ since: new Date(Date.now() - 2 * 3600e3).toISOString(), create: false })).filter((r) => r.changes?.length || r.skipped) } catch (e) { mirrored = [{ skipped: e.message }] } }
    return res.status(200).json({ ok: true, dry, window: `${todayStr} +45d`, changeCount: changes.length, changes, mirrored })
  } catch (e) {
    return res.status(500).json({ error: e.message, changes })
  }
}

// Create a survey job from a GHL calendar event (unassigned; office assigns).
async function createJobFromEvent(sb, e, survey_date, survey_time, cal = {}) {
  let contact = {}
  let assigned = null
  // Whoever GHL put on the appointment (round robin or the office) wins; else the calendar's default surveyor.
  assigned = await profileIdForGhlUser(e.assignedUserId)
  if (!assigned && cal.assign_email) { const { data: p } = await sb.from('pc_profiles').select('id').ilike('email', cal.assign_email).maybeSingle(); assigned = p?.id || null }
  try { const c = await ghl(`/contacts/${e.contactId}`); contact = c?.contact || {} } catch { /* use event title */ }
  const customerName = (contact.firstName || contact.lastName) ? `${contact.firstName || ''} ${contact.lastName || ''}`.trim() : (e.title || 'New booking')
  const address = contact.address1 ? [contact.address1, contact.city].filter(Boolean).join(', ') : (e.address || '')
  const year = new Date().getFullYear()
  const { data: rows } = await sb.from('survey_jobs').select('job_number').like('job_number', `SRV-${year}-%`)
  let n = Math.max(300, 1 + (rows || []).reduce((m, r) => { const mm = String(r.job_number).match(/(\d+)\s*$/); return mm ? Math.max(m, parseInt(mm[1], 10)) : m }, 0))
  for (let attempt = 0; attempt < 50; attempt++, n++) {
    const { data: created, error } = await sb.from('survey_jobs').insert({
      job_number: `SRV-${year}-${String(n).padStart(4, '0')}`, status: 'booked',
      customer_name: customerName, customer_email: contact.email || '', customer_phone: contact.phone || '',
      property_address: address, property_postcode: contact.postalCode || '',
      survey_date, survey_time, ghl_contact_id: e.contactId || null, ghl_appointment_id: e.id,
      pipeline_stage: 'booked', survey_type: cal.survey_type || null, assigned_surveyor_id: assigned,
    }).select().single()
    if (!error) { await sb.from('audit_log').insert({ job_id: created.id, user_id: null, action: 'reconcile_created', detail: `Job created by reconciler from GHL booking (${survey_date} ${survey_time})${assigned ? '' : ' — needs a surveyor assigned'}` }); return created }
    if (!/duplicate|unique/i.test(error.message)) throw error
  }
}
