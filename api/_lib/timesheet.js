import { admin } from './supabaseAdmin.js'
import { APP_URL } from './notify.js'

// A person's timesheet for a month in one division: every day they recorded
// on a job (the time entries the job sheets and office corrections wrote) and
// every non-job pay day (training, yard, travel). Read live - the timesheets
// table only holds the status. Mirrors timesheetRows() in src/data/queries.js.
export const monthEnd = (month) => { const d = new Date(`${month}T00:00:00`); return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10) }
export const monthLabel = (month) => new Date(`${month}T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

const cleanNote = (n) => String(n || '').replace(/^second engineer$/i, '').replace(/\s*-?\s*(backfilled from ghl|corrected by the office)/i, '').replace(/^(second engineer|labourer \(day rate\))\s*-?\s*$/i, '').trim() || null
export async function timesheetData(division_id, profile_id, month) {
  const sb = admin(), end = monthEnd(month)
  const [{ data: division }, { data: person }, { data: entries }, { data: days }, { data: sheet }] = await Promise.all([
    sb.from('divisions').select('*').eq('id', division_id).single(),
    sb.from('profiles').select('id, full_name, email').eq('id', profile_id).single(),
    sb.from('time_entries').select('*, jobs(job_number, customer_name, postcode), visits(day_no, profile_id, hours, ooh_hours, helper_hours, helper_ooh_hours)').eq('division_id', division_id).eq('profile_id', profile_id).gte('date', month).lte('date', end).not('hours', 'is', null).order('date'),
    sb.from('pay_items').select('*').eq('division_id', division_id).eq('profile_id', profile_id).is('job_id', null).gte('date', month).lte('date', end).order('date'),
    sb.from('timesheets').select('*').eq('division_id', division_id).eq('profile_id', profile_id).eq('month', month).maybeSingle(),
  ])
  const rows = [
    ...(entries || []).map((t) => {
      const v = t.visits, lead = v ? v.profile_id === profile_id : true
      const r1 = v ? Number(lead ? v.hours : v.helper_hours) || 0 : t.out_of_hours ? 0 : Number(t.hours) || 0
      const r2 = v ? Number(lead ? v.ooh_hours : v.helper_ooh_hours) || 0 : t.out_of_hours ? Number(t.hours) || 0 : 0
      return { id: t.id, kind: 'job', date: t.date, start: t.start_time, end: t.end_time, hours: Number(t.hours) || 0, r1, r2, note: cleanNote(t.note), job_number: t.jobs?.job_number, customer_name: t.jobs?.customer_name, postcode: t.jobs?.postcode, day_no: v?.day_no, role: v && !lead ? 'second' : 'lead' }
    }),
    ...(days || []).map((p) => ({ id: p.id, kind: 'day', date: p.date, hours: Number(p.hours) || 0, r1: Number(p.hours) || 0, r2: 0, note: p.note || 'Day', amount: Number(p.total) || 0 })),
  ].sort((a, b) => a.date.localeCompare(b.date) || String(a.start || '').localeCompare(String(b.start || '')))
  const totals = { days: new Set(rows.map((r) => r.date)).size, hours: rows.reduce((t, r) => t + r.hours, 0), r1: rows.reduce((t, r) => t + r.r1, 0), r2: rows.reduce((t, r) => t + r.r2, 0) }
  return { division, person, month, rows, totals, sheet }
}

// The email that asks an engineer to check their timesheet (the PDF is
// attached by send-queued).
export function timesheetEmail({ division, person, month, totals, sheet }) {
  const label = monthLabel(month), first = String(person.full_name || '').split(' ')[0]
  const subject = `Timesheet - ${label} - please check`
  const body = [`Hi ${first},`, '',
    `Your timesheet for ${label} is ready to check: ${totals.days} ${totals.days === 1 ? 'day' : 'days'}, ${totals.hours} hours${totals.r2 ? ` (${totals.r2} out of hours)` : ''}. The PDF is attached.`, '',
    `Have a look and press "Looks right", or tell us what is wrong: ${APP_URL}/field/timesheets?ts=${sheet.id}`, '',
    'If anything is missing or the hours are out, say so there and the office will put it right before pay day.', '',
    division.name].join('\n')
  return { subject, body }
}
