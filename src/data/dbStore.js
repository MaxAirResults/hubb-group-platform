// The real store: Supabase behind the same API as mockStore.js.
//
// Shape: one in-memory snapshot in the SAME shape the pages already read
// (see mockStore / seed.js), loaded from the database and reloaded after
// every write. Reads are scoped by row-level security, so `loadAll()` simply
// selects each table and gets back what this person may see. Simple on
// purpose: no cache invalidation, no partial updates - write, then reload.

import { useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase'
import { isInvoiceable } from '../lib/status'
import { fmtDay, fmtDate, todayISO, nowHHMM, hoursBetween } from '../lib/dates'
import { computePay, renderTemplate, invoiceTotals } from './queries'
import { INCOMING } from './seed'

const EMPTY = { divisions: [], people: [], members: [], jobs: [], reports: [], invoices: [], rates: [], integrations: [],
  activity: [], time_entries: [], materials: [], pay_items: [], messages: [], photos: [], notes: [], visits: [], timesheets: [], counters: {}, ready: false }

let state = EMPTY
const listeners = new Set()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l) => (listeners.add(l), () => listeners.delete(l))
export const useStore = () => useSyncExternalStore(subscribe, () => state, () => state)
export const getState = () => state

import { engineerMessage } from '../../api/_lib/notify.js'
const BUCKET = 'hubb-files'
const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const year = () => new Date().getFullYear()

// ── load ────────────────────────────────────────────────────────────
const sel = async (table, q = '*') => {
  const { data, error } = await supabase.from(table).select(q)
  if (error) { console.error(`load ${table}:`, error.message); return [] }
  return data || []
}

function mapDivision(d) {
  return { id: d.id, slug: d.slug, name: d.name, legal_entity: d.legal_entity, accent: d.accent, vat_rate: Number(d.vat_rate), active: d.active,
    settings: { job_prefix: d.job_prefix, field_role: d.field_role, field_label: d.field_label, report_label: d.report_label, billing: d.billing,
      materials_markup_pct: d.materials_markup_pct == null ? null : Number(d.materials_markup_pct),
      pay: d.billing === 'time_and_materials' ? { labour_share_pct: num(d.pay_labour_share_pct), gas_share_pct: num(d.pay_gas_share_pct),
        materials_reimburse_pct: num(d.pay_materials_reimburse_pct) ?? 100, materials_cap: num(d.pay_materials_cap) } : null,
      company: d.company || {}, templates: d.templates || {} } }
}
const num = (v) => (v == null ? null : Number(v))

// Signed URLs are good for an hour; keep them for 50 minutes so a reload does not re-sign every photo.
const urlCache = new Map()
async function signedUrls(paths) {
  const want = [...new Set(paths.filter(Boolean))]
  const fresh = want.filter((p) => !urlCache.has(p) || urlCache.get(p).at < Date.now() - 50 * 60 * 1000)
  if (fresh.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(fresh, 3600)
    for (const d of data || []) if (d.signedUrl && d.path) urlCache.set(d.path, { url: d.signedUrl, at: Date.now() })
  }
  return Object.fromEntries(want.map((p) => [p, urlCache.get(p)?.url]).filter(([, u]) => u))
}

// One load at a time; anything that asks while a load is running gets one more load afterwards.
let loading = null, dirty = false, rtChannel = null
export async function loadAll() {
  if (loading) { dirty = true; return loading }
  loading = (async () => { try { await loadAllNow() } finally { loading = null; if (dirty) { dirty = false; await loadAll() } } })()
  return loading
}
// Realtime: when any row in these tables changes (another user, a webhook, a cron), reload once, 1.5 s later.
export function startRealtime() {
  if (rtChannel || !supabase) return
  let t = null
  const bump = () => { clearTimeout(t); t = setTimeout(() => loadAll(), 1500) }
  rtChannel = supabase.channel('ops')
  for (const table of ['jobs', 'visits', 'invoices', 'pay_items', 'time_entries', 'activity', 'messages', 'notes', 'report_photos', 'materials', 'timesheets', 'leak_reports', 'division_members']) rtChannel.on('postgres_changes', { event: '*', schema: 'public', table }, bump)
  rtChannel.subscribe()
}
export function stopRealtime() { if (rtChannel) { supabase.removeChannel(rtChannel); rtChannel = null } }
async function loadAllNow() {
  const [divisions, people, members, jobs, reports, invoices, rates, integrations, activity, time_entries, materials, pay_items, messages, photos, notes, visits, timesheets] =
    await Promise.all([
      sel('divisions'), sel('profiles', 'id, full_name, email, phone, active, created_at, is_group_owner, last_division_id, qualifications'), sel('division_members'), sel('jobs'), sel('leak_reports'), sel('invoices'), sel('rate_cards'),
      sel('division_integration_status'), sel('activity'), sel('time_entries'), sel('materials'), sel('pay_items'), sel('messages'), sel('report_photos'), sel('notes'), sel('visits'), sel('timesheets'),
    ])
  // Pay columns come from a view only owner/admins can read; others see nulls.
  const pay = Object.fromEntries((await sel('profiles_pay')).map((x) => [x.id, x]))
  for (const p of people) { p.pay_type = pay[p.id]?.pay_type ?? null; p.day_rate = pay[p.id]?.day_rate ?? null }
  const urls = await signedUrls([...photos.map((p) => p.path), ...reports.map((r) => r.engineer_signature_path)])
  const name = (id) => people.find((p) => p.id === id)?.full_name
  state = {
    ready: true, counters: {},
    divisions: divisions.map(mapDivision),
    people: people.map((p) => ({ id: p.id, full_name: p.full_name, email: p.email, phone: p.phone, is_group_owner: p.is_group_owner, active: p.active, last_division_id: p.last_division_id, pay_type: p.pay_type || 'share', day_rate: p.day_rate == null ? null : Number(p.day_rate) })),
    members: members.map((m) => ({ division_id: m.division_id, profile_id: m.profile_id, role: m.role })),
    jobs: jobs.map((j) => ({ ...j, scheduled_date: j.scheduled_date || null })),
    reports: reports.map((r) => ({ ...r, by: r.submitted_by, engineer_signature: urls[r.engineer_signature_path] || '' })),
    invoices: invoices.map((i) => ({ ...i, lines: i.lines || [] })),
    rates: rates.map((r) => ({ ...r, unit_price: num(r.unit_price), tbc: r.unit_price == null })),
    integrations: integrations.map((i) => ({ division_id: i.division_id, provider: i.provider, connected: i.connected, account: i.external_name, note: i.connected ? '' : i.provider === 'email' ? 'A Gmail address and an app password' : 'Connect when the integrations step is built' })),
    activity: activity.map((a) => ({ id: a.id, job_id: a.job_id, division_id: a.division_id, at: a.at, who: name(a.actor_id) || name(a.actor_label) || a.actor_label || 'System', what: a.what })),
    time_entries: time_entries.map((t) => ({ ...t, start: t.start_time, end: t.end_time, hours: num(t.hours) })),
    materials: materials.map((m) => ({ ...m, qty: Number(m.qty), unit_cost: Number(m.unit_cost) })),
    pay_items: pay_items.map((p) => ({ ...p, hours: Number(p.hours), labour: Number(p.labour), gas: Number(p.gas), materials: Number(p.materials), materials_cost: Number(p.materials_cost), total: Number(p.total) })),
    messages: messages.map((m) => ({ ...m, to: m.to_addr, by: m.by_label })),
    photos: photos.map((p) => ({ id: p.id, job_id: p.job_id, division_id: p.division_id, step: p.step, caption: p.caption, path: p.path, visit_id: p.visit_id, data: urls[p.path] || '' })),
    notes, timesheets,
    visits: visits.map((v) => ({ ...v, hours: Number(v.hours), ooh_hours: Number(v.ooh_hours) || 0, helper_hours: Number(v.helper_hours) || 0, helper_ooh_hours: Number(v.helper_ooh_hours) || 0, helper_gas_pct: Number(v.helper_gas_pct) || 0, tracer_bottles: Number(v.tracer_bottles) || 0, tracer_price: v.tracer_price == null ? null : Number(v.tracer_price) })),
  }
  emit()
}

export function reset() { state = EMPTY; emit() }

// Remember which division this person was last looking at.
export async function rememberDivision(profile_id, division_id) {
  if (!division_id || division_id === 'all') return
  await supabase.from('profiles').update({ last_division_id: division_id }).eq('id', profile_id)
}

// ── helpers ─────────────────────────────────────────────────────────
const div = (id) => state.divisions.find((d) => d.id === id)
const person = (id) => state.people.find((p) => p.id === id)
const whoName = (id) => person(id)?.full_name ?? 'System'
const fail = (where, error) => { if (error) { console.error(where, error.message); throw new Error(`${where}: ${error.message}`) } }

async function log(job_id, division_id, actor, what) {
  // actor: a profile id (uuid) or a label like 'System' / 'GHL'
  const isId = typeof actor === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(actor)
  const row = { job_id, division_id, what, ...(isId ? { actor_id: actor } : { actor_label: actor || 'System' }) }
  const { error } = await supabase.from('activity').insert(row); fail('activity', error)
}

async function nextNumber(division_id, kind) {
  const { data, error } = await supabase.rpc('next_number', { p_division: division_id, p_kind: kind }); fail('next_number', error)
  return data
}

async function sendMessage(job, templateKey, extra = {}, by = 'System') {
  const d = div(job.division_id)
  const t = d?.settings.templates?.[templateKey]
  if (!t || t.channel === 'none') return   // sent by GHL's own workflow
  const ctx = renderTemplate.context(state, job, extra)
  const { error } = await supabase.from('messages').insert({
    job_id: job.id, division_id: d.id, channel: t.channel, template: templateKey, by_label: by, status: 'queued',
    to_addr: t.channel === 'email' ? job.customer_email : job.customer_phone,
    subject: t.subject ? renderTemplate(t.subject, ctx) : null, body: renderTemplate(t.body, ctx),
  })
  // A message that can't be logged must never block the job itself.
  if (error) console.warn('message log:', error.message)
}

async function after(fn) { await fn(); await loadAll() }

// ── jobs ────────────────────────────────────────────────────────────
export async function createJob(division_id, fields, byId) {
  await ensureMember(division_id, fields.assigned_to); await ensureMember(division_id, fields.helper_id)
  const job_number = await nextNumber(division_id, 'job')
  const works = div(division_id)?.settings?.billing === 'quote'
  const status = works ? (fields.scheduled_date && fields.assigned_to ? 'works_booked' : 'accepted') : 'booked'
  const { data, error } = await supabase.from('jobs').insert({ division_id, job_number, status, created_by: byId, ...(works ? { owner_id: byId, next_action: 'Plan the works: dates, crew, materials' } : {}), ...fields }).select().single(); fail('job', error)
  await log(data.id, division_id, byId, works ? `Works booked by hand${data.scheduled_date ? ` to start ${fmtDay(data.scheduled_date).toLowerCase()}` : ''}` : `Booked by hand for ${fmtDay(data.scheduled_date).toLowerCase()}, ${data.scheduled_time || 'time TBC'}`)
  if (data.assigned_to) { await log(data.id, division_id, byId, `Assigned ${whoName(data.assigned_to)}`); await notifyEngineer(data, data.assigned_to, 'assigned', { mate: data.helper_id ? whoName(data.helper_id) : null }) }
  if (data.helper_id) await notifyEngineer(data, data.helper_id, 'second', { mate: whoName(data.assigned_to) })
  // the customer goes into GHL too, so they get GHL's confirmation and the invoice goes through GHL Invoicing
  if (!works && data.scheduled_date && !data.ghl_contact_id) await mirrorAppointment(data.id, data.scheduled_date, data.scheduled_time, 'create')
  await loadAll()
  return data
}

export async function ingestGhlBooking(division_id, payload) {
  const job_number = await nextNumber(division_id, 'job')
  const { data, error } = await supabase.from('jobs').insert({ division_id, job_number, status: 'booked', synced_at: now(), ...payload }).select().single(); fail('job', error)
  await log(data.id, division_id, 'GHL', `Booked in GHL for ${fmtDay(data.scheduled_date).toLowerCase()}, ${data.scheduled_time} - synced to the platform`)
  await sendMessage(data, 'booking_confirmed')
  await loadAll()
  return data
}

export function simulateGhlBooking(division_id) {
  const used = new Set(state.jobs.map((j) => j.customer_name))
  const pick = INCOMING.find((c) => !used.has(c.customer_name)) || INCOMING[Math.floor(Math.random() * INCOMING.length)]
  const slots = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30']
  const d = new Date(); if (Math.random() > 0.6) d.setDate(d.getDate() + 1)
  const seq = Math.floor(Math.random() * 9000) + 1000
  return ingestGhlBooking(division_id, { ...pick, scheduled_date: d.toISOString().slice(0, 10), scheduled_time: slots[Math.floor(Math.random() * slots.length)],
    ghl_contact_id: `ghl-c-${seq}`, ghl_appointment_id: `ghl-a-${seq}` })
}

export const patchJob = (id, patch) => after(async () => fail('job', (await supabase.from('jobs').update({ ...patch, updated_at: now() }).eq('id', id)).error))

// The office edits "what the customer reported" (GHL's Job Description
// field at booking time, often blank or terse).
export const setReported = (id, reported, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === id); if (!j) return
  fail('job', (await supabase.from('jobs').update({ reported, updated_at: now() }).eq('id', id)).error)
  await log(id, j.division_id, byId, 'Job description updated')
})
// The office closes a job that will never get a job sheet: done and invoiced in GHL, a no-show,
// booked in error, or cancelled. Nothing else fires; it just leaves the live boards and the digest.
export const CLOSE_REASONS = [
  ['done_ghl', 'Completed - invoiced in GHL', 'closed'],
  ['no_show', 'No show / no access', 'closed'],
  ['error', 'Booked in error / duplicate', 'closed'],
  ['customer_cancelled', 'Cancelled by the customer', 'cancelled'],
]
export const closeJob = (id, reason, byId, note) => after(async () => {
  const j = state.jobs.find((x) => x.id === id); if (!j) return
  const r = CLOSE_REASONS.find((x) => x[0] === reason) || CLOSE_REASONS[0]
  fail('job', (await supabase.from('jobs').update({ status: r[2], return_requested: false, updated_at: now() }).eq('id', id)).error)
  await log(id, j.division_id, byId, `Closed: ${r[1]}${note ? ` - ${note}` : ''}`)
})
export const setStage = (id, status, byId, note) => after(async () => {
  const j = state.jobs.find((x) => x.id === id); if (!j) return
  fail('job', (await supabase.from('jobs').update({ status, updated_at: now() }).eq('id', id)).error)
  await log(id, j.division_id, byId, note || `Moved to ${status.replace('_', ' ')}`)
  if (['cancelled', 'lost'].includes(status) && (j.scheduled_date || '') >= todayISO()) for (const pid of [j.assigned_to, j.helper_id]) if (pid) await notifyEngineer(j, pid, 'cancelled')
})

// Tell an engineer about a job - email, and a text through GHL if they have a
// mobile. Goes through the messages queue (delivered within a minute).
async function notifyEngineer(job, profile_id, kind, extra = {}) {
  const p = person(profile_id); const d = div(job.division_id)
  // Off by default (Max, 23 Nov 2026): engineers work from the app and the
  // office posts the run sheet in the WhatsApp group. company.engineer_alerts = true turns it on.
  if (!p || p.active === false || !d || d.settings.company?.engineer_alerts !== true) return
  const m = engineerMessage(kind, { job, division: d, ...extra })
  const rows = []
  if (p.email) rows.push({ job_id: job.id, division_id: d.id, channel: 'email', template: `engineer_${kind}`, by_label: 'System', status: 'queued', to_addr: p.email, subject: m.subject, body: m.body })
  if (p.phone) rows.push({ job_id: job.id, division_id: d.id, channel: 'sms', template: `engineer_${kind}`, by_label: 'System', status: 'queued', to_addr: p.phone, subject: p.full_name, body: m.sms })
  if (rows.length) { const { error } = await supabase.from('messages').insert(rows); if (error) console.warn('notifyEngineer', error.message) }
}

// Someone from another team put on a job joins this division as field staff,
// so they can see the job in their app and appear on this team's list.
async function ensureMember(division_id, profile_id) {
  if (!profile_id || state.members.some((m) => m.division_id === division_id && m.profile_id === profile_id)) return
  const d = div(division_id)
  const { error } = await supabase.from('division_members').upsert({ division_id, profile_id, role: d?.settings.field_role || 'engineer' })
  if (error) console.warn('ensureMember', error.message); else state = { ...state, members: [...state.members, { division_id, profile_id, role: d?.settings.field_role || 'engineer' }] }
}

export const dispatchJob = (id, { assigned_to, scheduled_date, scheduled_time, helper_id }, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === id); if (!j) return
  const helper = helper_id || null
  await ensureMember(j.division_id, assigned_to); await ensureMember(j.division_id, helper)
  const worksJob = div(j.division_id)?.settings?.billing === 'quote'
  fail('job', (await supabase.from('jobs').update({ assigned_to, scheduled_date, scheduled_time, helper_id: helper, return_requested: false, return_date: null, return_time: null, updated_at: now(), ...(worksJob && ['accepted', 'materials'].includes(j.status) && assigned_to && scheduled_date ? { status: 'works_booked' } : {}) }).eq('id', id)).error)
  const what = [assigned_to !== j.assigned_to ? `Assigned ${whoName(assigned_to)}` : null,
    j.return_requested ? `return visit booked for ${fmtDay(scheduled_date).toLowerCase()}, ${scheduled_time || 'time TBC'}` : null,
    helper !== (j.helper_id || null) ? (helper ? `${whoName(helper)} added as second engineer` : 'second engineer removed') : null,
    !j.return_requested && (scheduled_date !== j.scheduled_date || scheduled_time !== j.scheduled_time) ? `moved to ${fmtDay(scheduled_date).toLowerCase()}, ${scheduled_time || 'time TBC'}` : null].filter(Boolean).join(' · ') || 'Booking confirmed'
  await log(id, j.division_id, byId, what.charAt(0).toUpperCase() + what.slice(1))
  if (!j.assigned_to && assigned_to) await sendMessage({ ...j, assigned_to, scheduled_date, scheduled_time }, 'booking_confirmed')
  const next = { ...j, assigned_to, scheduled_date, scheduled_time, helper_id: helper }
  const movedSlot = scheduled_date !== j.scheduled_date || scheduled_time !== j.scheduled_time
  if (assigned_to && assigned_to !== j.assigned_to) await notifyEngineer(next, assigned_to, j.return_requested ? 'return' : 'assigned', { mate: helper ? whoName(helper) : null })
  else if (assigned_to && j.return_requested) await notifyEngineer(next, assigned_to, 'return', { mate: helper ? whoName(helper) : null })
  else if (assigned_to && movedSlot) await notifyEngineer(next, assigned_to, 'moved')
  if (helper && helper !== (j.helper_id || null)) await notifyEngineer(next, helper, 'second', { mate: whoName(assigned_to) })
  else if (helper && (movedSlot || j.return_requested)) await notifyEngineer(next, helper, j.return_requested ? 'return' : 'moved', { mate: whoName(assigned_to) })
  // Mirror it in GHL: a return visit is a new appointment on the customer's
  // contact (GHL then sends its confirmation); a moved slot moves the existing one.
  const moved = scheduled_date !== j.scheduled_date || scheduled_time !== j.scheduled_time
  if (worksJob && scheduled_date && !j.ghl_appointment_id) {
    // Remedial works from a survey: first booking creates the GHL appointment (reminders) and sends our booking confirmation.
    await mirrorAppointment(id, scheduled_date, scheduled_time, 'create')
    await pcWorks('works-confirm', { jobId: id })
  } else if (worksJob && scheduled_date && moved) {
    await mirrorAppointment(id, scheduled_date, scheduled_time, 'move')
    await pcWorks('works-confirm', { jobId: id, moved: true })
  } else if (j.ghl_contact_id && (j.return_requested || moved)) await mirrorAppointment(id, scheduled_date, scheduled_time, j.return_requested ? 'return' : 'move')
})

// Property Care server steps that follow a works booking or payment. Best effort: the booking itself is already saved.
async function pcWorks(name, body) {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const r = await fetch(`/api/pc/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify(body) })
    const out = await r.json().catch(() => ({}))
    if (!r.ok) console.warn(name, out.error || r.status)
    return out
  } catch (e) { console.warn(name, e.message); return null }
}

async function mirrorAppointment(job_id, date, time, mode) {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const r = await fetch('/api/ghl-appointment', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ job_id, date, time, mode }) })
    const out = await r.json().catch(() => ({}))
    if (!r.ok) console.warn('ghl appointment:', out.error || r.status)
  } catch (e) { console.warn('ghl appointment:', e.message) }
}

// Per job: invoice every day on site (default) or one invoice at the end.
export const setInvoiceEachDay = (job_id, value, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  fail('job', (await supabase.from('jobs').update({ invoice_each_day: value, updated_at: now() }).eq('id', job_id)).error)
  await log(job_id, j.division_id, byId, value ? 'Invoicing each day on site' : 'One invoice at the end of the job - agreed with the customer')
})

export const sendTemplate = (job_id, templateKey, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  await sendMessage(j, templateKey, {}, whoName(byId))
  await log(job_id, j.division_id, byId, `Sent "${templateKey.replace(/_/g, ' ')}"`)
})

// ── time ────────────────────────────────────────────────────────────
export const clockOn = (job_id, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  const works = div(j.division_id)?.settings?.billing === 'quote'
  fail('job', (await supabase.from('jobs').update({ status: works ? 'in_progress' : 'on_site', updated_at: now() }).eq('id', job_id)).error)
  const open = state.time_entries.find((t) => t.job_id === job_id && t.profile_id === byId && t.kind === 'on_site' && !t.end)
  if (!open) fail('time', (await supabase.from('time_entries').insert({ job_id, division_id: j.division_id, profile_id: byId, date: todayISO(), start_time: nowHHMM(), kind: 'on_site', source: 'clock' })).error)
  await log(job_id, j.division_id, byId, 'On site - clocked on')
})

export const addTimeEntry = (job_id, f, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  const hours = f.hours != null && f.hours !== '' ? Number(f.hours) : hoursBetween(f.start, f.end)
  fail('time', (await supabase.from('time_entries').insert({ job_id, division_id: j.division_id, profile_id: f.profile_id, date: f.date, start_time: f.start, end_time: f.end, hours, kind: f.kind, billable: f.billable, out_of_hours: f.out_of_hours, note: f.note, source: 'office' })).error)
  await log(job_id, j.division_id, byId, `Time added: ${hours} hr ${f.kind.replace('_', ' ')} for ${whoName(f.profile_id)}`)
})
export const deleteTimeEntry = (id) => after(async () => fail('time', (await supabase.from('time_entries').delete().eq('id', id)).error))

// ── pay ─────────────────────────────────────────────────────────────
export const setPayStatus = (division_id, profile_id, start, end, status) => after(async () => {
  const from = status === 'approved' ? ['due'] : ['due', 'approved']
  const patch = status === 'approved' ? { status, approved_at: now() } : { status, paid_at: now() }
  fail('pay', (await supabase.from('pay_items').update(patch).eq('division_id', division_id).eq('profile_id', profile_id).gte('earned', start).lte('earned', end).in('status', from)).error)
})

export const setDivisionPay = (division_id, patch) => after(async () => {
  const cols = { labour_share_pct: 'pay_labour_share_pct', gas_share_pct: 'pay_gas_share_pct', materials_reimburse_pct: 'pay_materials_reimburse_pct', materials_cap: 'pay_materials_cap' }
  const row = Object.fromEntries(Object.entries(patch).map(([k, v]) => [cols[k], v]))
  fail('division', (await supabase.from('divisions').update(row).eq('id', division_id)).error)
})
export const setDivisionSetting = (division_id, key, value) => after(async () => fail('division', (await supabase.from('divisions').update({ [key]: value }).eq('id', division_id)).error))
export const setTemplate = (division_id, key, patch) => after(async () => {
  const d = div(division_id)
  const templates = { ...d.settings.templates, [key]: { ...(d.settings.templates[key] || {}), ...patch } }
  fail('division', (await supabase.from('divisions').update({ templates }).eq('id', division_id)).error)
})
export const setCompany = (division_id, patch) => after(async () => {
  const d = div(division_id)
  fail('division', (await supabase.from('divisions').update({ company: { ...d.settings.company, ...patch } }).eq('id', division_id)).error)
})

// ── materials ───────────────────────────────────────────────────────
export const addMaterial = (job_id, f, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  fail('material', (await supabase.from('materials').insert({ job_id, division_id: j.division_id, profile_id: byId, description: f.description, supplier: f.supplier, qty: f.qty, unit_cost: f.unit_cost, source: 'office' })).error)
  await log(job_id, j.division_id, byId, `Material added: ${f.description}`)
})
export const deleteMaterial = (id) => after(async () => fail('material', (await supabase.from('materials').delete().eq('id', id)).error))

async function uploadDataUrl(path, dataUrl) {
  const blob = await (await fetch(dataUrl)).blob()
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { upsert: true, contentType: blob.type }); fail('upload', error)
  return path
}

// ── the report ──────────────────────────────────────────────────────
// Field: files the Leak Detection Report (sections, photos, signature).
// Nothing financial happens here - that's the job sheet.
export const submitReport = (job_id, report, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  const d = div(j.division_id)
  const base = `${d.id}/${job_id}`

  // photos + signature -> storage
  const existing = new Set(state.photos.filter((p) => p.job_id === job_id && p.step !== 'receipts').map((p) => p.id))
  const keep = new Set((report.photos || []).map((p) => p.id))
  const gone = [...existing].filter((id) => !keep.has(id))
  if (gone.length) await supabase.from('report_photos').delete().in('id', gone)
  let sort = 0
  for (const p of report.photos || []) {
    sort += 1
    if (existing.has(p.id)) { await supabase.from('report_photos').update({ sort, step: p.step }).eq('id', p.id); continue }
    const path = await uploadDataUrl(`${base}/${p.id}.jpg`, p.data)
    fail('photo', (await supabase.from('report_photos').insert({ id: p.id, job_id, division_id: d.id, step: p.step, path, caption: p.caption || '', sort })).error)
  }
  let engineer_signature_path = null
  if (report.engineer_signature?.startsWith('data:')) engineer_signature_path = await uploadDataUrl(`${base}/signature-${byId}.png`, report.engineer_signature)
  else if (report.engineer_signature) engineer_signature_path = state.reports.find((r) => r.job_id === job_id)?.engineer_signature_path || null

  const { photos: _p, materials: _m, engineer_signature: _s, by: _b, hours: _h, tracer_gas: _t, out_of_hours: _o, ...rest } = report
  const row = { ...rest, job_id, division_id: d.id, submitted_by: byId, submitted_at: now(), signed_at: now(), engineer_signature_path }
  for (const k of ['sent_at', 'sent_to', 'created_at', 'id', 'sheet_submitted_at', 'pdf_path']) delete row[k]
  const prior = state.reports.find((r) => r.job_id === job_id)
  if (prior) fail('report', (await supabase.from('leak_reports').update(row).eq('job_id', job_id)).error)
  else fail('report', (await supabase.from('leak_reports').insert(row)).error)
  await log(job_id, d.id, byId, report.leak_found === 'yes' ? 'Report filed - leak found' : 'Report filed - no leak found')
  // Remedial works or drying needed: the office picks it up (To do, notification, GHL tag).
  await pcWorks('follow-on', { jobId: job_id })
})

// Field: the job sheet for one day on site (a "visit"). Closes the clock with
// the confirmed hours, files the day's materials and receipts, writes the
// engineer's pay item for the day (held until the customer pays) and - for a
// time-and-materials division - raises the invoice: one per day unless the
// office has agreed a single invoice at the end with the customer. The
// engineer says whether the job is complete or they are back another day.
// Finishing the job needs the report filed; a continuing day does not.
export const submitSheet = (job_id, sheet, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  const d = div(j.division_id)
  const prior = state.reports.find((r) => r.job_id === job_id)
  const complete = sheet.complete !== false
  if (!(sheet.summary || '').trim()) throw new Error('Add a summary of what was done today.')
  if (complete && !prior?.submitted_at) throw new Error('File the Leak Detection Report before finishing the job.')
  if (complete && !(prior.remedial_required || '').trim()) throw new Error('Fill in the remedial works required on the report (section 1.4) before finishing the job.')
  if (!complete && !sheet.next_date) throw new Error('Say when you are back on site.')
  const helper_id = sheet.helper_id || null
  const helper_hours = helper_id ? Number(sheet.helper_hours) || 0 : 0
  const helper_ooh_hours = helper_id ? Number(sheet.helper_ooh_hours) || 0 : 0
  if (helper_id && helper_id === byId) throw new Error('The second engineer needs to be someone else.')
  if (helper_id && !(helper_hours + helper_ooh_hours > 0)) throw new Error("Put in the second engineer's hours on site.")
  const visits = state.visits.filter((v) => v.job_id === job_id).sort((a, b) => a.day_no - b.day_no)
  const open = state.time_entries.find((t) => t.job_id === job_id && t.profile_id === byId && t.kind === 'on_site' && !t.end)
  // a named past day being amended; else today's sheet - an open clock means a
  // new day on site, even if a sheet was filed earlier today
  const named = sheet.visit_id ? visits.find((v) => v.id === sheet.visit_id && v.profile_id === byId) : null
  const editing = named || (!open && visits.find((v) => v.date === todayISO() && v.profile_id === byId)) || null
  const today = editing?.date || todayISO()
  const editingInv = editing?.invoice_id ? state.invoices.find((i) => i.id === editing.invoice_id) : null
  if (editingInv?.status === 'paid') throw new Error('Today has been paid, so the sheet is locked. Ask the office if something needs changing.')
  const daily = j.invoice_each_day !== false
  const day_no = editing ? editing.day_no : visits.length + 1
  const multiDay = !complete || day_no > 1

  const rate = (m) => state.rates.find((r) => r.division_id === d.id && r.description.includes(m))
  const standard = rate('hourly')?.unit_price ?? 0
  const ooh = rate('Out-of-hours')?.unit_price
  const gas = rate('Tracer')?.unit_price ?? 0
  const hours = Number(sheet.hours) || 0
  const ooh_hours = Number(sheet.ooh_hours) || 0
  const tracer_bottles = Math.max(0, Math.round(Number(sheet.tracer_bottles) || 0))
  if (!(hours + ooh_hours > 0)) throw new Error('Put in the hours on site.')
  const oohRate = ooh ?? standard
  // price per bottle: the sheet's figure if it was changed, else the rate card
  const tracer_price = tracer_bottles > 0 && sheet.tracer_price !== '' && sheet.tracer_price != null && Number(sheet.tracer_price) !== gas ? Number(sheet.tracer_price) : null
  const gasEach = tracer_price ?? gas
  const base = `${d.id}/${job_id}`
  const arrived_at = sheet.arrived_at || open?.start || prior?.arrived_at || nowHHMM()
  const left_at = sheet.left_at || nowHHMM()

  // the visit row
  // half the gas pay each when the engineer ticked it; the office can set any split later
  const helper_gas_pct = helper_id && tracer_bottles > 0 && sheet.split_gas ? 50 : 0
  const vrow = { job_id, division_id: d.id, profile_id: byId, day_no, date: today, arrived_at, left_at, hours, ooh_hours, tracer_gas: tracer_bottles > 0, tracer_bottles, tracer_price, out_of_hours: ooh_hours > 0, helper_id, helper_hours, helper_ooh_hours, helper_gas_pct,
    summary: (sheet.summary || '').trim() || null, office_notes: sheet.office_notes || null, continues: !complete, next_date: complete ? null : sheet.next_date, next_time: complete ? null : (sheet.next_time || j.scheduled_time || null), submitted_at: now() }
  let visit_id = editing?.id
  if (editing) fail('visit', (await supabase.from('visits').update(vrow).eq('id', editing.id)).error)
  else { const { data, error } = await supabase.from('visits').insert(vrow).select('id').single(); fail('visit', error); visit_id = data.id }

  // time: close the open entry (or create one) with the hours the engineer confirmed
  await supabase.from('time_entries').delete().eq('visit_id', visit_id)
  if (open) fail('time', (await supabase.from('time_entries').update({ start_time: arrived_at, end_time: left_at, hours: hours + ooh_hours, out_of_hours: ooh_hours > 0, source: 'report', visit_id }).eq('id', open.id)).error)
  else fail('time', (await supabase.from('time_entries').insert({ job_id, division_id: d.id, profile_id: byId, date: today, start_time: arrived_at, end_time: left_at, hours: hours + ooh_hours, out_of_hours: ooh_hours > 0, source: 'report', visit_id })).error)
  if (helper_id) fail('time', (await supabase.from('time_entries').insert({ job_id, division_id: d.id, profile_id: helper_id, date: today, hours: helper_hours + helper_ooh_hours, out_of_hours: helper_ooh_hours > 0, note: 'Second engineer', source: 'report', visit_id })).error)

  // materials + receipts for the day
  await supabase.from('materials').delete().eq('visit_id', visit_id)
  const mats = (sheet.materials || []).filter((m) => m.description).map((m) => ({ job_id, division_id: d.id, profile_id: byId, source: 'report', visit_id, description: m.description, supplier: m.supplier || '', qty: Number(m.qty) || 1, unit_cost: Number(m.unit_cost) || 0, paid_by: m.paid_by === 'helper' && helper_id ? helper_id : byId }))
  if (mats.length) fail('materials', (await supabase.from('materials').insert(mats)).error)
  const existing = new Set(state.photos.filter((p) => p.job_id === job_id && p.step === 'receipts' && p.visit_id === visit_id).map((p) => p.id))
  const keep = new Set((sheet.receipts || []).map((p) => p.id))
  const gone = [...existing].filter((id) => !keep.has(id))
  if (gone.length) await supabase.from('report_photos').delete().in('id', gone)
  for (const p of sheet.receipts || []) {
    if (existing.has(p.id)) continue
    const path = await uploadDataUrl(`${base}/${p.id}.jpg`, p.data)
    fail('photo', (await supabase.from('report_photos').insert({ id: p.id, job_id, division_id: d.id, step: 'receipts', path, caption: '', visit_id })).error)
  }
  if (prior) fail('report', (await supabase.from('leak_reports').update({ hours: hours + ooh_hours, tracer_gas: tracer_bottles > 0, out_of_hours: ooh_hours > 0, office_notes: sheet.office_notes || prior.office_notes || null, sheet_submitted_at: now() }).eq('job_id', job_id)).error)

  // the pay item for the day: held until the customer pays
  const thisVisit = { ...vrow, id: visit_id }
  const costOf = (who) => mats.filter((m) => m.paid_by === who).reduce((t, m) => t + m.qty * m.unit_cost, 0)
  const gasTotal = tracer_bottles * gasEach
  const pay = computePay(d, { hours, hourly: standard, ooh_hours, ooh_hourly: oohRate, gas: gasTotal * (1 - helper_gas_pct / 100), materials_cost: costOf(byId) })
  if (pay) {
    const existingPay = state.pay_items.find((p) => p.visit_id === visit_id && p.profile_id === byId)
    if (!existingPay || existingPay.status === 'held') {
      if (existingPay) await supabase.from('pay_items').delete().eq('id', existingPay.id)
      fail('pay', (await supabase.from('pay_items').insert({ job_id, division_id: d.id, profile_id: byId, visit_id, date: today, hours: hours + ooh_hours, ...pay, status: 'held' })).error)
    }
  }
  // the second engineer's pay for the day: their labour share (or a labourer's
  // flat day rate), their share of the gas if it was split, and anything they paid for
  const otherPays = state.pay_items.filter((p) => p.visit_id === visit_id && p.profile_id !== byId)
  if (!otherPays.some((p) => p.status !== 'held')) {
    for (const op of otherPays) await supabase.from('pay_items').delete().eq('id', op.id)
    let helperPerson = helper_id ? person(helper_id) : null
    // An engineer lead cannot see colleagues' rates in the store; ask the database for this one helper.
    let helperPay0 = helperPerson && helperPerson.pay_type ? helperPerson : null
    if (helper_id && !helperPay0) { const { data: hp } = await supabase.rpc('helper_pay', { p_profile: helper_id }); const row = Array.isArray(hp) ? hp[0] : hp; helperPerson = { ...(helperPerson || {}), pay_type: row?.pay_type || 'share', day_rate: row?.day_rate ?? null } }
    const dayRate = helperPerson?.pay_type === 'day_rate'
    const extras = helper_id ? computePay(d, { hours: 0, hourly: 0, gas: gasTotal * (helper_gas_pct / 100), materials_cost: costOf(helper_id) }) : null
    const helperPay = !helper_id ? null : dayRate
      ? { labour: Number(helperPerson.day_rate) || 0, gas: extras.gas, materials: extras.materials, materials_cost: extras.materials_cost, capped: extras.capped, total: Math.round(((Number(helperPerson.day_rate) || 0) + extras.gas + extras.materials) * 100) / 100 }
      : computePay(d, { hours: helper_hours, hourly: standard, ooh_hours: helper_ooh_hours, ooh_hourly: oohRate, gas: gasTotal * (helper_gas_pct / 100), materials_cost: costOf(helper_id) })
    if (helper_id) fail('visit', (await supabase.from('visits').update({ helper_pay_type: dayRate ? 'day_rate' : 'share', helper_day_rate: dayRate ? helperPerson.day_rate : null }).eq('id', visit_id)).error)
    if (helperPay) fail('pay', (await supabase.from('pay_items').insert({ job_id, division_id: d.id, profile_id: helper_id, visit_id, date: today, hours: helper_hours + helper_ooh_hours, ...helperPay, kind: dayRate ? 'day_rate' : 'share', status: 'held' })).error)
  }

  // the invoice: this day's (daily) or the whole job's (single, on the last day)
  const pct = d.settings.materials_markup_pct
  const auto = d.settings.billing === 'time_and_materials'
  const dayLabel = (v) => ` (day ${v.day_no}, ${fmtDate(v.date)})`
  const linesFor = (v, vmats, label) => {
    const out = []
    const h = Number(v.hours) || 0, oh = Number(v.ooh_hours) || 0
    if (h) out.push({ description: `Leak detection - on-site hours, rate 1${label}`, qty: h, unit: 'hr', unit_price: standard })
    if (oh) out.push({ description: `Leak detection - out of hours, rate 2${label}`, qty: oh, unit: 'hr', unit_price: oohRate, tbc: ooh == null ? 'rate TBC' : null })
    const hh = v.helper_id ? Number(v.helper_hours) || 0 : 0, hoh = v.helper_id ? Number(v.helper_ooh_hours) || 0 : 0
    if (hh) out.push({ description: `Second engineer - on-site hours, rate 1${label}`, qty: hh, unit: 'hr', unit_price: standard })
    if (hoh) out.push({ description: `Second engineer - out of hours, rate 2${label}`, qty: hoh, unit: 'hr', unit_price: oohRate, tbc: ooh == null ? 'rate TBC' : null })
    const bottles = Number(v.tracer_bottles) || (v.tracer_gas ? 1 : 0)
    if (bottles) out.push({ description: `Tracer gas detection${bottles > 1 ? ` - ${bottles} bottles` : ''}${label}`, qty: bottles, unit: 'bottle', unit_price: v.tracer_price != null ? Number(v.tracer_price) : gas })
    for (const m of vmats) out.push({ description: `Materials - ${m.description}`, qty: Number(m.qty), unit: 'item', unit_price: pct == null ? Number(m.unit_cost) : Math.round(Number(m.unit_cost) * (1 + pct / 100) * 100) / 100, tbc: pct == null ? 'mark-up TBC' : null })
    return out
  }
  const summaryOf = (v, label) => (v.summary ? `${label}${v.summary}` : '')
  let lines = null, invVisit = null, notes = null
  if (daily) { lines = linesFor(thisVisit, mats, multiDay ? dayLabel(thisVisit) : ''); invVisit = visit_id; notes = summaryOf(thisVisit, multiDay ? `Day ${day_no}, ${fmtDate(today)}: ` : '') }
  else if (complete) {
    const all = [...visits.filter((v) => v.id !== visit_id), thisVisit].sort((a, b) => a.day_no - b.day_no)
    lines = all.flatMap((v) => linesFor(v, v.id === visit_id ? mats : state.materials.filter((m) => m.visit_id === v.id), all.length > 1 ? dayLabel(v) : ''))
    notes = all.map((v) => summaryOf(v, all.length > 1 ? `Day ${v.day_no}, ${fmtDate(v.date)}: ` : '')).filter(Boolean).join('\n')
  }
  let number = null, totals = null, inv_id = null
  if (lines) {
    const priorInv = state.invoices.find((i) => i.job_id === job_id && i.status !== 'paid' && i.status !== 'void' && (invVisit ? i.visit_id === invVisit : !i.visit_id))
    number = priorInv?.number || (auto ? await nextNumber(d.id, 'invoice') : null)
    totals = invoiceTotals({ lines }, d.vat_rate)
    const inv = { job_id, division_id: d.id, visit_id: invVisit, notes, number, status: auto ? 'raised' : 'draft', auto, lines, subtotal: totals.subtotal, vat: totals.vat, total: totals.total, raised_at: auto ? now() : null, payment_link: null }
    inv_id = priorInv?.id
    if (priorInv) fail('invoice', (await supabase.from('invoices').update(inv).eq('id', priorInv.id)).error)
    else { const { data, error } = await supabase.from('invoices').insert(inv).select('id').single(); fail('invoice', error); inv_id = data.id }
    if (invVisit) fail('visit', (await supabase.from('visits').update({ invoice_id: inv_id }).eq('id', visit_id)).error)
  }

  // the job: complete and awaiting payment, or back for another day
  const dayWord = multiDay ? `Day ${day_no} job sheet` : 'Job sheet'
  // amending an earlier day of a job that has moved on: the day changes, the job's state does not
  const pastDay = Boolean(named) && visits.some((v) => v.day_no > named.day_no)
  const detail = `${hours + ooh_hours} hr${ooh_hours ? ` (${ooh_hours} out of hours)` : ''}${helper_id ? ` + ${whoName(helper_id)} ${helper_hours + helper_ooh_hours} hr` : ''}${tracer_bottles ? `, tracer gas x${tracer_bottles}` : ''}${mats.length ? `, ${mats.length} material${mats.length === 1 ? '' : 's'}` : ''}`
  if (pastDay) {
    await log(job_id, d.id, byId, `${dayWord} amended - ${detail}`)
  } else if (complete) {
    fail('job', (await supabase.from('jobs').update({ status: auto ? 'invoiced' : 'works_complete', return_requested: false, return_date: null, return_time: null, updated_at: now() }).eq('id', job_id)).error)
    await log(job_id, d.id, byId, `${dayWord} submitted - ${detail}${multiDay ? ' - job complete' : ''}`)
  } else {
    // a return is a request: the job comes off the schedule until the office books it
    fail('job', (await supabase.from('jobs').update({ status: 'booked', scheduled_date: null, scheduled_time: null, return_requested: true, return_date: sheet.next_date, return_time: sheet.next_time || null, updated_at: now() }).eq('id', job_id)).error)
    await log(job_id, d.id, byId, `${dayWord} submitted - ${detail} - return visit requested for ${fmtDay(sheet.next_date).toLowerCase()}, ${sheet.next_time || 'time TBC'} - office to book it in`)
  }
  if (lines && auto) {
    await log(job_id, d.id, 'System', `Invoice ${number}${invVisit && multiDay ? ` for day ${day_no}` : ''} raised (${d.legal_entity}) - automatic`)
    await deliverInvoice(j, inv_id)
  } else if (!daily && !complete) {
    await log(job_id, d.id, 'System', 'Not invoiced today - one invoice at the end of the job, as agreed with the customer')
  }
})

// How the customer gets the invoice: always from GHL Invoicing (GHL emails/
// texts its own invoice with a Pay now link, and the sync marks ours paid when
// GHL says so). The API creates the GHL contact first if the job has none. If
// GHL refuses, nothing goes to the customer: the job log says so and the
// owner gets an alert to send it from GHL by hand. The app's own invoice
// template is not used.
async function deliverInvoice(j, invoice_id) {
  return ghlInvoice(invoice_id, 'send')
}
async function ghlInvoice(invoice_id, action, extra = {}) {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const r = await fetch('/api/ghl-invoice', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ invoice_id, action, ...extra }) })
    const out = await r.json().catch(() => ({}))
    if (!r.ok || out.ok === false) console.warn('ghl invoice:', out.error || out.skipped || r.status)
    return out
  } catch (e) { console.warn('ghl invoice:', e.message); return { ok: false, error: e.message } }
}

// Chase an unpaid invoice: GHL sends its invoice again. An invoice that never
// reached GHL (an earlier failure) is created and sent there now.
export const remindInvoice = (invoice_id) => after(async () => {
  const inv = state.invoices.find((i) => i.id === invoice_id); if (!inv) return
  await ghlInvoice(invoice_id, inv.ghl_invoice_id ? 'resend' : 'send')
})

// ── invoices ────────────────────────────────────────────────────────
export const raiseInvoice = (job_id, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); const d = div(j?.division_id)
  if (!j || !d || !isInvoiceable(d.slug, j.status)) return
  const number = await nextNumber(d.id, 'invoice')
  const draft = state.invoices.find((i) => i.job_id === job_id && i.status === 'draft')
  const row = { number, status: 'raised', raised_at: now() }
  let inv_id = draft?.id
  if (draft) fail('invoice', (await supabase.from('invoices').update(row).eq('id', draft.id)).error)
  else { const { data, error } = await supabase.from('invoices').insert({ job_id, division_id: d.id, lines: [], ...row }).select('id').single(); fail('invoice', error); inv_id = data.id }
  fail('job', (await supabase.from('jobs').update({ status: 'invoiced', updated_at: now() }).eq('id', job_id)).error)
  await log(job_id, d.id, byId, `Invoice ${number} raised in ${d.legal_entity}`)
  await deliverInvoice(j, inv_id)
})

// Payment lands on one invoice. Releases the pay item(s) it covers; once the
// job is complete and every invoice on it is paid, the report is emailed.
export const markPaid = (invoice_id, byId, via, extra = {}) => after(async () => {
  const inv = state.invoices.find((i) => i.id === invoice_id); if (!inv) return
  const j = state.jobs.find((x) => x.id === inv.job_id); if (!j) return
  const d = div(j.division_id)
  if (extra.receipt?.data) {
    const path = await uploadDataUrl(`${d.id}/${j.id}/card-${inv.id}.jpg`, extra.receipt.data)
    fail('photo', (await supabase.from('report_photos').insert({ id: extra.receipt.id, job_id: j.id, division_id: d.id, step: 'card_receipt', path, caption: inv.number || '', visit_id: inv.visit_id || null })).error)
  }
  const auto = d.settings.billing === 'time_and_materials'
  const held = state.pay_items.filter((p) => p.job_id === j.id && p.status === 'held' && (inv.visit_id ? p.visit_id === inv.visit_id : true))
  fail('invoice', (await supabase.from('invoices').update({ status: 'paid', paid_at: now(), paid_via: via || (byId ? 'manual' : 'stripe') }).eq('id', inv.id)).error)
  if (inv.ghl_invoice_id && via !== 'ghl') await ghlInvoice(inv.id, 'record_payment', { mode: via === 'card_machine' ? 'card' : 'bank_transfer' })
  for (const h of held) fail('pay', (await supabase.from('pay_items').update({ status: 'due', earned: todayISO() }).eq('id', h.id)).error)
  const others = state.invoices.filter((i) => i.job_id === j.id && i.id !== inv.id && i.status === 'raised')
  const jobDone = !['booked', 'on_site'].includes(j.status)
  const allPaid = jobDone && others.length === 0
  const report = state.reports.find((r) => r.job_id === j.id)
  await log(j.id, d.id, byId || 'Stripe', `Payment received${via === 'card_machine' ? ' on the card machine' : ''}${inv.number ? ` for ${inv.number}` : ''}`)
  if (allPaid) {
    fail('job', (await supabase.from('jobs').update({ status: auto && report ? 'report_sent' : 'paid', updated_at: now() }).eq('id', j.id)).error)
    if (d.settings.billing === 'quote' && j.pc_job_id) await pcWorks('works-paid', { jobId: j.id })
    if (auto && report) {
      fail('report', (await supabase.from('leak_reports').update({ sent_at: now(), sent_to: j.customer_email }).eq('job_id', j.id)).error)
      await log(j.id, d.id, 'System', `Report emailed to ${j.customer_email || 'the customer'} - automatic on payment`)
      await sendMessage(j, 'report')
    }
  } else if (jobDone && others.length) {
    await log(j.id, d.id, 'System', `${others.length} invoice${others.length === 1 ? '' : 's'} still outstanding on this job - report goes out when they are paid`)
  }
  for (const h of held) await log(j.id, d.id, 'System', `${whoName(h.profile_id)}'s £${h.total.toFixed(2)} for ${inv.visit_id ? 'this day' : 'this job'} released for the next pay run`)
})

// ── rates, team, divisions, integrations ────────────────────────────
export const upsertRate = (rate) => after(async () => {
  const row = { division_id: rate.division_id, category: rate.category, description: rate.description, unit: rate.unit, unit_price: rate.unit_price ?? null }
  fail('rate', (rate.id ? await supabase.from('rate_cards').update(row).eq('id', rate.id) : await supabase.from('rate_cards').insert(row)).error)
})
export const deleteRate = (id) => after(async () => fail('rate', (await supabase.from('rate_cards').delete().eq('id', id)).error))

// Office adds a person: goes through the server function (service key)
// which creates the login, the profile and the membership in one go.
export async function addPerson({ full_name, email, phone, password, division_id, division_ids, role }) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/invite-user', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify({ full_name, email, phone, password, division_id, division_ids, role }) })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.error || `Could not add them (${r.status})`)
  await loadAll()
  return { id: body.id, existing: body.existing }
}
// Office edits someone's account (name, login email, mobile, new password,
// switched on/off). Goes through the server because the login lives in auth.
export async function updatePerson({ profile_id, full_name, email, phone, password, active, pay_type, day_rate }) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/update-user', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify({ profile_id, full_name, email, phone, password: password || undefined, active, pay_type, day_rate }) })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.error || `Could not save (${r.status})`)
  await loadAll()
  return body
}
// Office corrects who was on site for a recorded day (lead, second engineer, hours) - pay is re-split.
export async function editVisit(form) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/edit-visit', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify(form) })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.error || `Could not save the day (${r.status})`)
  await loadAll()
  return body
}
// Office pays someone for a day that was not a job (training, yard, travel).
async function payDayCall(method, body) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/pay-day', { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify(body) })
  const out = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(out.error || `Could not save (${r.status})`)
  await loadAll()
  return out
}
export const addPayDay = (fields) => payDayCall('POST', fields)
export const editPayDay = (fields) => payDayCall('PATCH', fields)
export const removePayDay = (id) => payDayCall('DELETE', { id })
// Monthly timesheets: publish, send to the engineer, the engineer's answer,
// and office corrections to a time entry's clock times.
async function timesheetCall(body) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/timesheets', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify(body) })
  const out = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(out.error || `Could not save (${r.status})`)
  await loadAll()
  return out
}
export const publishTimesheets = (division_id, month, profile_id) => timesheetCall({ action: 'publish', division_id, month, profile_id })
export const sendTimesheet = (id) => timesheetCall({ action: 'send', id })
export const answerTimesheet = (id, action, note) => timesheetCall({ action, id, note })
export const editTimeEntry = (fields) => timesheetCall({ action: 'entry', ...fields })
// Office removes a cancelled job for good (wrong booking, duplicate, test).
export async function deleteJob(job_id) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/delete-job', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify({ job_id }) })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.error || `Could not remove the job (${r.status})`)
  await loadAll()
  return body
}
export const setMembership = (division_id, profile_id, role) => after(async () => {
  if (role) fail('member', (await supabase.from('division_members').upsert({ division_id, profile_id, role })).error)
  else fail('member', (await supabase.from('division_members').delete().eq('division_id', division_id).eq('profile_id', profile_id)).error)
})
export const addDivision = async ({ name, legal_entity, accent, field_label, job_prefix }) => {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
  const { data, error } = await supabase.from('divisions').insert({ slug, name, legal_entity, accent, job_prefix, field_label, report_label: `${name} Report` }).select().single(); fail('division', error)
  await loadAll(); return data
}
export function setIntegration() {
  throw new Error('Connecting Xero, GHL and Stripe is the integrations step - it comes with the server functions.')
}
export const addNote = ({ division_id, job_id = null, customer_key = null, body, visibility = 'office' }, byId) => after(async () =>
  fail('note', (await supabase.from('notes').insert({ division_id, job_id, customer_key, author_id: byId, body, visibility })).error))
export const deleteNote = (id) => after(async () => fail('note', (await supabase.from('notes').delete().eq('id', id)).error))

export function resetDemo() { /* nothing to reset on the real database */ }

// ── works (Property Care) ───────────────────────────────────────────
// The office plans a works job: who owns it, when it starts and for how
// long, what happens next, the stage.
export const updateWorks = (job_id, patch, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  const allowed = ['owner_id', 'works_days', 'next_action', 'scheduled_date', 'scheduled_time', 'works_value', 'scope', 'percent_complete', 'status']
  const row = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)))
  if (row.works_days != null) row.works_days = Math.max(1, Number(row.works_days) || 1)
  fail('job', (await supabase.from('jobs').update({ ...row, updated_at: now() }).eq('id', job_id)).error)
  const what = []
  if (row.status && row.status !== j.status) what.push(`moved to ${row.status.replace(/_/g, ' ')}`)
  if (row.owner_id !== undefined && row.owner_id !== j.owner_id) what.push(`owner ${row.owner_id ? whoName(row.owner_id) : 'cleared'}`)
  if (row.scheduled_date !== undefined && row.scheduled_date !== j.scheduled_date) what.push(`start ${row.scheduled_date ? fmtDay(row.scheduled_date) : 'cleared'}`)
  if (row.works_days != null && row.works_days !== j.works_days) what.push(`${row.works_days} day${row.works_days === 1 ? '' : 's'}`)
  if (row.next_action !== undefined && row.next_action !== j.next_action) what.push(`next: ${row.next_action || '-'}`)
  if (row.scope) what.push('scope updated')
  if (what.length) await log(job_id, j.division_id, byId, `Works: ${what.join(', ')}`)
})
// A material the office needs to get for the job (to order → ordered → delivered → on site).
export const addOrderMaterial = (job_id, f, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  fail('material', (await supabase.from('materials').insert({ job_id, division_id: j.division_id, profile_id: byId, description: f.description, supplier: f.supplier || '', qty: Number(f.qty) || 1, unit_cost: Number(f.unit_cost) || 0, source: 'office', status: f.status || 'to_order', needed_by: f.needed_by || null, note: f.note || null })).error)
  await log(job_id, j.division_id, byId, `Material to order: ${f.description}`)
})
export const setMaterial = (id, patch, byId) => after(async () => {
  const m = state.materials.find((x) => x.id === id); if (!m) return
  const row = { ...patch }
  if (patch.status === 'ordered' && m.status !== 'ordered') { row.ordered_at = now(); row.ordered_by = byId }
  fail('material', (await supabase.from('materials').update(row).eq('id', id)).error)
  if (patch.status && patch.status !== m.status) await log(m.job_id, m.division_id, byId, `${m.description}: ${patch.status.replace('_', ' ')}`)
})
// The crew's log for one day on a works job: hours, what was done, how far
// along, photos, anything they bought. Pays a day rate if the person has one.
export const submitWorksDay = (job_id, form, byId) => after(async () => {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  const d = div(j.division_id)
  if (!(form.summary || '').trim()) throw new Error('Say what was done today.')
  const hours = Number(form.hours) || 0
  if (!(hours > 0)) throw new Error('Put in the hours on site.')
  const today = todayISO()
  const visits = state.visits.filter((v) => v.job_id === job_id)
  const open = state.time_entries.find((t) => t.job_id === job_id && t.profile_id === byId && t.kind === 'on_site' && !t.end)
  const existing = visits.find((v) => v.date === today && v.profile_id === byId) || null
  const day_no = existing ? existing.day_no : visits.length + 1
  const percent = Math.max(0, Math.min(100, Math.round(Number(form.percent) || 0)))
  const complete = Boolean(form.complete)
  const arrived_at = form.arrived_at || open?.start || existing?.arrived_at || nowHHMM(), left_at = form.left_at || nowHHMM()
  const vrow = { job_id, division_id: d.id, profile_id: byId, day_no, date: today, arrived_at, left_at, hours, ooh_hours: 0, tracer_gas: false, tracer_bottles: 0, out_of_hours: false,
    helper_id: form.helper_id || null, helper_hours: form.helper_id ? hours : 0, helper_ooh_hours: 0, summary: form.summary.trim(), office_notes: form.office_notes || null, continues: !complete, percent_complete: complete ? 100 : percent, submitted_at: now() }
  let visit_id = existing?.id
  if (existing) fail('visit', (await supabase.from('visits').update(vrow).eq('id', existing.id)).error)
  else { const { data, error } = await supabase.from('visits').insert(vrow).select('id').single(); fail('visit', error); visit_id = data.id }
  await supabase.from('time_entries').delete().eq('visit_id', visit_id)
  if (open) fail('time', (await supabase.from('time_entries').update({ start_time: arrived_at, end_time: left_at, hours, source: 'report', visit_id }).eq('id', open.id)).error)
  else fail('time', (await supabase.from('time_entries').insert({ job_id, division_id: d.id, profile_id: byId, date: today, start_time: arrived_at, end_time: left_at, hours, source: 'report', visit_id })).error)
  if (form.helper_id) fail('time', (await supabase.from('time_entries').insert({ job_id, division_id: d.id, profile_id: form.helper_id, date: today, hours, source: 'report', note: 'Second person', visit_id })).error)
  // what they bought today: reimbursed in full to whoever paid
  await supabase.from('materials').delete().eq('visit_id', visit_id)
  const mats = (form.materials || []).filter((m) => m.description).map((m) => ({ job_id, division_id: d.id, profile_id: byId, source: 'report', visit_id, description: m.description, supplier: m.supplier || '', qty: Number(m.qty) || 1, unit_cost: Number(m.unit_cost) || 0, paid_by: m.paid_by === 'helper' && form.helper_id ? form.helper_id : byId }))
  if (mats.length) fail('materials', (await supabase.from('materials').insert(mats)).error)
  // photos of the day's work
  const base = `${d.id}/${job_id}`
  const had = new Set(state.photos.filter((p) => p.job_id === job_id && p.visit_id === visit_id).map((p) => p.id))
  for (const p of form.photos || []) {
    if (had.has(p.id)) continue
    const path = await uploadDataUrl(`${base}/${p.id}.jpg`, p.data)
    fail('photo', (await supabase.from('report_photos').insert({ id: p.id, job_id, division_id: d.id, step: 'works', path, caption: p.caption || '', visit_id })).error)
  }
  // pay: a day rate for anyone who has one, plus what they paid for; due straight away
  const reimb = (d.settings.pay?.materials_reimburse_pct ?? 100) / 100
  await supabase.from('pay_items').delete().eq('visit_id', visit_id).eq('status', 'held')
  await supabase.from('pay_items').delete().eq('visit_id', visit_id).eq('status', 'due')
  for (const pid of [byId, form.helper_id].filter(Boolean)) {
    const who = person(pid)
    const rate = who?.pay_type === 'day_rate' ? Number(who.day_rate) || 0 : 0
    const cost = mats.filter((m) => m.paid_by === pid).reduce((t, m) => t + m.qty * m.unit_cost, 0)
    const materials = Math.round(cost * reimb * 100) / 100
    if (!(rate > 0 || materials > 0)) continue
    fail('pay', (await supabase.from('pay_items').insert({ job_id, division_id: d.id, profile_id: pid, visit_id, date: today, earned: today, hours, labour: rate, gas: 0, materials, materials_cost: cost, capped: false, total: Math.round((rate + materials) * 100) / 100, status: 'due', kind: rate > 0 ? 'day_rate' : 'share' })).error)
  }
  const patch = { percent_complete: complete ? 100 : percent, updated_at: now(), status: complete ? 'works_complete' : (j.status === 'snagging' ? 'snagging' : 'in_progress') }
  fail('job', (await supabase.from('jobs').update(patch).eq('id', job_id)).error)
  await log(job_id, d.id, byId, `Day ${day_no} logged - ${hours} hr, ${complete ? 'job complete' : `${percent}% done`}${mats.length ? `, ${mats.length} material${mats.length === 1 ? '' : 's'} bought` : ''}${form.helper_id ? ` + ${whoName(form.helper_id)}` : ''}`)
})
// Pull accepted quotes in from the survey app now, rather than waiting for the half-hourly sync.
