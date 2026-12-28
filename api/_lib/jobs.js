import { admin } from './supabaseAdmin.js'

// Shared job helpers for the server functions.
export async function nextNumber(division_id, kind) {
  const { data, error } = await admin().rpc('next_number', { p_division: division_id, p_kind: kind })
  if (error) throw error
  return data
}

export async function logActivity(job_id, division_id, actor_label, what) {
  await admin().from('activity').insert({ job_id, division_id, actor_label, what })
}

// Queue a templated message for the job's customer. The send-queued function
// delivers it. {{placeholders}} are filled here, server-side.
import { engineerMessage } from './notify.js'

// Tell an engineer about a job (assigned, second engineer, return booked,
// moved, cancelled): an email and, if they have a mobile, a text through the
// division's GHL sub-account. Both go through the messages queue.
export async function notifyEngineer(job, division, profile_id, kind, { mate } = {}) {
  // off unless the division's company.engineer_alerts is true (see README)
  if (!profile_id || division?.company?.engineer_alerts !== true) return
  const sb = admin()
  const { data: p } = await sb.from('profiles').select('full_name, email, phone, active').eq('id', profile_id).maybeSingle()
  if (!p || p.active === false) return
  const m = engineerMessage(kind, { job, division, mate })
  const rows = []
  if (p.email) rows.push({ job_id: job.id, division_id: division.id, channel: 'email', template: `engineer_${kind}`, by_label: 'System', status: 'queued', to_addr: p.email, subject: m.subject, body: m.body })
  if (p.phone) rows.push({ job_id: job.id, division_id: division.id, channel: 'sms', template: `engineer_${kind}`, by_label: 'System', status: 'queued', to_addr: p.phone, subject: p.full_name, body: m.sms })
  if (rows.length) await sb.from('messages').insert(rows)
}

// Something went wrong that a person has to deal with: email the group
// owner(s) now, through the division's mailbox. The daily digest repeats
// anything still open.
export async function alertOwner(division_id, subject, body, job_id = null) {
  const sb = admin()
  const { data: owners } = await sb.from('profiles').select('email').eq('is_group_owner', true).neq('active', false)
  const rows = (owners || []).filter((o) => o.email).map((o) => ({ job_id, division_id, channel: 'email', template: 'alert', by_label: 'System', status: 'queued', to_addr: o.email, subject: `[HUBB app] ${subject}`, body }))
  if (rows.length) await sb.from('messages').insert(rows)
}

export async function queueMessage(job, division, templateKey, extra = {}, by = 'System') {
  const t = division.templates?.[templateKey]
  if (!t || t.channel === 'none') return   // 'none' = GHL's own workflow sends this one
  const sb = admin()
  let engineer = 'our engineer'
  if (job.assigned_to) { const { data } = await sb.from('profiles').select('full_name').eq('id', job.assigned_to).maybeSingle(); engineer = data?.full_name || engineer }
  const today = new Date().toISOString().slice(0, 10)
  const dateLabel = !job.scheduled_date ? '' : job.scheduled_date === today ? 'today' : new Date(`${job.scheduled_date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const ctx = { first_name: (job.customer_name || '').split(' ')[0], customer_name: job.customer_name, address: job.address, postcode: job.postcode,
    date: dateLabel, time: job.scheduled_time || '', engineer, job_number: job.job_number, company_phone: division.company?.phone || '', company_email: division.company?.email || '', ...extra }
  const fill = (s) => String(s || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => ctx[k] ?? '')
  await sb.from('messages').insert({ job_id: job.id, division_id: division.id, channel: t.channel, template: templateKey, by_label: by, status: 'queued',
    to_addr: t.channel === 'email' ? job.customer_email : job.customer_phone, subject: t.subject ? fill(t.subject) : null, body: fill(t.body) })
}
