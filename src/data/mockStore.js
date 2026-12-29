// The prototype's live state. A single immutable object, replaced on every
// mutation, persisted to localStorage so what you click survives a refresh.
//
// This file is the stand-in for Supabase. Every mutation below becomes one
// insert/update (or one server function) when the backend lands; the pages
// call these by name and don't care which it is.

import { useSyncExternalStore } from 'react'
import { seed, INCOMING } from './seed'
import { isInvoiceable } from '../lib/status'
import { fmtDay, fmtDate, todayISO, nowHHMM, hoursBetween } from '../lib/dates'
import { computePay, renderTemplate, invoiceTotals } from './queries'

const KEY = 'hubb.demo.v11'
const listeners = new Set()
let state = load()

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* private window or blocked storage - run from seed */ }
  return seed()
}

function commit(next) {
  state = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* ignore */ }
  listeners.forEach((l) => l())
}

const subscribe = (l) => (listeners.add(l), () => listeners.delete(l))
const getSnapshot = () => state

export function useStore() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
export const getState = () => state

// ── helpers ─────────────────────────────────────────────────────────
const now = () => new Date().toISOString()
const uid = () => Math.random().toString(36).slice(2, 10)
const year = () => new Date().getFullYear()
const whoName = (s, id) => s.people.find((p) => p.id === id)?.full_name ?? 'System'
const divisionOf = (s, id) => s.divisions.find((d) => d.id === id)
const logged = (s, job_id, division_id, who, what) =>
  [...s.activity, { id: uid(), job_id, division_id, at: now(), who, what }]
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1)

// Send a templated message to the job's customer and log it. Real version:
// WhatsApp via the division's GHL, email via the division's mailbox.
function sendMessage(s, job, templateKey, extra = {}, by = 'System') {
  const d = divisionOf(s, job.division_id)
  const t = d.settings.templates?.[templateKey]
  if (!t || t.channel === 'none') return s.messages
  const ctx = renderTemplate.context(s, job, extra)
  const msg = {
    id: uid(), job_id: job.id, division_id: d.id, at: now(), channel: t.channel, template: templateKey, by, status: 'delivered',
    to: t.channel === 'email' ? job.customer_email : job.customer_phone,
    subject: t.subject ? renderTemplate(t.subject, ctx) : undefined,
    body: renderTemplate(t.body, ctx),
  }
  return [...s.messages, msg]
}

export function remindInvoice(invoice_id, byId) {
  const inv = state.invoices.find((i) => i.id === invoice_id); if (!inv) return
  return sendTemplate(inv.job_id, 'payment_reminder', byId)
}
export function sendTemplate(job_id, templateKey, byId) {
  const s = state
  const j = s.jobs.find((x) => x.id === job_id)
  if (!j) return
  const t = divisionOf(s, j.division_id).settings.templates?.[templateKey]
  commit({ ...s, messages: sendMessage(s, j, templateKey, {}, whoName(s, byId)),
    activity: logged(s, job_id, j.division_id, whoName(s, byId), `Sent "${templateKey.replace(/_/g, ' ')}" by ${t?.channel || 'message'}`) })
}

function nextJobNumber(s, d) {
  const n = (s.counters[d.id] || 0) + 1
  return { n, job_number: `${d.settings.job_prefix}-${year()}-${String(n).padStart(4, '0')}` }
}

// ── jobs ────────────────────────────────────────────────────────────
//
// A job reaches the platform already BOOKED. Normally that is GHL's webhook
// (ingestGhlBooking); the office can also key one in by hand (createJob).
// Either way the first stage is Booked, and with no engineer attached it sits
// under "Needs an engineer".

export function createJob(division_id, fields, byId) {
  const s = state
  const d = divisionOf(s, division_id)
  const { n, job_number } = nextJobNumber(s, d)
  const job = {
    id: uid(), division_id, job_number, status: d?.settings?.billing === 'quote' ? (fields.scheduled_date && fields.assigned_to ? 'works_booked' : 'accepted') : 'booked', priority: 'standard', source: 'Phone',
    created_at: now(), assigned_to: null, scheduled_date: null, scheduled_time: null, works_days: 1, scope: [], percent_complete: 0,
    ghl_contact_id: null, ghl_appointment_id: null, synced_at: null, ...(d?.settings?.billing === 'quote' ? { owner_id: byId, next_action: 'Plan the works: dates, crew, materials' } : {}), ...fields,
  }
  const who = whoName(s, byId)
  let activity = logged(s, job.id, division_id, who,
    `Booked by hand for ${fmtDay(job.scheduled_date).toLowerCase()}, ${job.scheduled_time || 'time TBC'}`)
  if (job.assigned_to) activity = [...activity, { id: uid(), job_id: job.id, division_id, at: now(), who, what: `Assigned ${whoName(s, job.assigned_to)}` }]
  commit({ ...s, jobs: [job, ...s.jobs], activity, counters: { ...s.counters, [division_id]: n } })
  return job
}

// What the GHL "appointment booked" webhook will do: create the job as Booked
// and unassigned, carrying the GHL contact + appointment ids so the reconciler
// can match it later. The real one is hubb-survey-platform/api/ghl-webhook.js,
// ported per division.
export function ingestGhlBooking(division_id, payload) {
  const s = state
  const d = divisionOf(s, division_id)
  const { n, job_number } = nextJobNumber(s, d)
  const job = { id: uid(), division_id, job_number, status: 'booked', assigned_to: null, created_at: now(), synced_at: now(), ...payload }
  commit({
    ...s, jobs: [job, ...s.jobs], counters: { ...s.counters, [division_id]: n },
    messages: sendMessage(s, job, 'booking_confirmed'),
    activity: logged(s, job.id, division_id, 'GHL', `Booked in GHL for ${fmtDay(job.scheduled_date).toLowerCase()}, ${job.scheduled_time} - synced to the platform`),
  })
  return job
}

// Demo stand-in for the webhook firing.
export function simulateGhlBooking(division_id) {
  const s = state
  const used = new Set(s.jobs.map((j) => j.customer_name))
  const pick = INCOMING.find((c) => !used.has(c.customer_name)) || INCOMING[Math.floor(Math.random() * INCOMING.length)]
  const slots = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30']
  const today = new Date(); const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1)
  const z = (x) => String(x).padStart(2, '0')
  const iso = (dt) => `${dt.getFullYear()}-${z(dt.getMonth() + 1)}-${z(dt.getDate())}`
  const seq = Math.floor(Math.random() * 9000) + 1000
  return ingestGhlBooking(division_id, {
    ...pick, scheduled_date: Math.random() < 0.6 ? iso(today) : iso(tomorrow),
    scheduled_time: slots[Math.floor(Math.random() * slots.length)],
    ghl_contact_id: `ghl-c-${seq}`, ghl_appointment_id: `ghl-a-${seq}`,
  })
}

export function patchJob(id, patch) {
  commit({ ...state, jobs: state.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) })
}

export function setReported(id, reported, byId) {
  const s = state; const j = s.jobs.find((x) => x.id === id); if (!j) return
  commit({ ...s, jobs: s.jobs.map((x) => (x.id === id ? { ...x, reported } : x)), activity: logged(s, id, j.division_id, whoName(s, byId), 'Job description updated') })
}
export async function editVisit({ visit_id, profile_id, hours, ooh_hours, helper_id, helper_hours, helper_ooh_hours, helper_pay_type, helper_day_rate, helper_gas_pct }) {
  const s = state; const v = (s.visits || []).find((x) => x.id === visit_id); if (!v) return
  commit({ ...s, visits: s.visits.map((x) => (x.id === visit_id ? { ...x, profile_id, hours: Number(hours) || 0, ooh_hours: Number(ooh_hours) || 0, helper_id: helper_id || null, helper_hours: helper_id ? Number(helper_hours) || 0 : 0, helper_ooh_hours: helper_id ? Number(helper_ooh_hours) || 0 : 0, helper_pay_type: helper_id ? helper_pay_type : null, helper_day_rate: helper_pay_type === 'day_rate' ? Number(helper_day_rate) || 0 : null, helper_gas_pct: helper_id ? Number(helper_gas_pct) || 0 : 0 } : x)) })
  return { ok: true }
}
export async function addPayDay({ division_id, profile_id, date, note, amount, hours }) {
  const s = state
  commit({ ...s, pay_items: [...(s.pay_items || []), { id: `pd-${Date.now()}`, job_id: null, visit_id: null, division_id, profile_id, date, earned: date, hours: Number(hours) || 0, labour: Number(amount), gas: 0, materials: 0, materials_cost: 0, capped: false, total: Number(amount), status: 'due', kind: 'extra', note }] })
  return { ok: true }
}
export async function removePayDay(id) { commit({ ...state, pay_items: state.pay_items.filter((p) => p.id !== id) }); return { ok: true } }
export async function deleteJob(id) {
  const s = state
  commit({ ...s, jobs: s.jobs.filter((j) => j.id !== id), visits: (s.visits || []).filter((v) => v.job_id !== id), invoices: s.invoices.filter((i) => i.job_id !== id),
    activity: s.activity.filter((a) => a.job_id !== id), pay_items: (s.pay_items || []).filter((p) => p.job_id !== id), time_entries: (s.time_entries || []).filter((t) => t.job_id !== id), materials: (s.materials || []).filter((m) => m.job_id !== id) })
  return { ok: true }
}
export function setStage(id, status, byId, note) {
  const s = state
  const j = s.jobs.find((x) => x.id === id)
  if (!j) return
  commit({ ...s, jobs: s.jobs.map((x) => (x.id === id ? { ...x, status } : x)),
    activity: logged(s, id, j.division_id, whoName(s, byId), note || `Moved to ${status.replace('_', ' ')}`) })
}

// Office: put an engineer on a booked job, and move the slot if needed.
function withMembers(s, division_id, ids) {
  const d = s.divisions.find((x) => x.id === division_id)
  const add = ids.filter((id) => id && !s.members.some((m) => m.division_id === division_id && m.profile_id === id)).map((profile_id) => ({ division_id, profile_id, role: d?.settings.field_role || 'engineer' }))
  return add.length ? { ...s, members: [...s.members, ...add] } : s
}
export function dispatchJob(id, { assigned_to, scheduled_date, scheduled_time, helper_id }, byId) {
  const s = withMembers(state, state.jobs.find((x) => x.id === id)?.division_id, [assigned_to, helper_id])
  const j = s.jobs.find((x) => x.id === id)
  if (!j) return
  const helper = helper_id || null
  const what = [
    assigned_to !== j.assigned_to ? `Assigned ${whoName(s, assigned_to)}` : null,
    j.return_requested ? `return visit booked for ${fmtDay(scheduled_date).toLowerCase()}, ${scheduled_time || 'time TBC'}` : null,
    helper !== (j.helper_id || null) ? (helper ? `${whoName(s, helper)} added as second engineer` : 'second engineer removed') : null,
    !j.return_requested && (scheduled_date !== j.scheduled_date || scheduled_time !== j.scheduled_time) ? `moved to ${fmtDay(scheduled_date).toLowerCase()}, ${scheduled_time || 'time TBC'}` : null,
  ].filter(Boolean).join(' · ') || 'Booking confirmed'
  const updated = { ...j, assigned_to, scheduled_date, scheduled_time, helper_id: helper, return_requested: false, return_date: null, return_time: null }
  commit({ ...s, jobs: s.jobs.map((x) => (x.id === id ? updated : x)),
    messages: !j.assigned_to && assigned_to ? sendMessage(s, updated, 'booking_confirmed') : s.messages,
    activity: logged(s, id, j.division_id, whoName(s, byId), cap(what)) })
}

// ── time ────────────────────────────────────────────────────────────
// A time entry row in the demo's shape (mirrors the time_entries table).
const entry = (f) => ({ id: uid(), kind: 'on_site', billable: true, out_of_hours: false, note: '', source: 'clock', created_at: now(), ...f })

// Per job: invoice every day on site (default) or one invoice at the end.
export function setInvoiceEachDay(job_id, value, byId) {
  const s = state
  const j = s.jobs.find((x) => x.id === job_id)
  if (!j) return
  commit({ ...s, jobs: s.jobs.map((x) => (x.id === job_id ? { ...x, invoice_each_day: value } : x)),
    activity: logged(s, job_id, j.division_id, whoName(s, byId), value ? 'Invoicing each day on site' : 'One invoice at the end of the job - agreed with the customer') })
}

export function clockOn(job_id, byId) {
  const s = state
  const j = s.jobs.find((x) => x.id === job_id)
  if (!j) return
  const open = s.time_entries.find((t) => t.job_id === job_id && t.profile_id === byId && !t.end)
  commit({
    ...s,
    jobs: s.jobs.map((x) => (x.id === job_id ? { ...x, status: divisionOf(s, j.division_id)?.settings?.billing === 'quote' ? 'in_progress' : 'on_site' } : x)),
    time_entries: open ? s.time_entries : [...s.time_entries, entry({ job_id, division_id: j.division_id, profile_id: byId, date: todayISO(), start: nowHHMM(), end: null, hours: null })],
    activity: logged(s, job_id, j.division_id, whoName(s, byId), 'On site - clocked on'),
  })
}

export function addTimeEntry(job_id, fields, byId) {
  const s = state
  const j = s.jobs.find((x) => x.id === job_id)
  if (!j) return
  const hours = fields.hours != null && fields.hours !== '' ? Number(fields.hours) : hoursBetween(fields.start, fields.end)
  const t = entry({ ...fields, job_id, division_id: j.division_id, hours })
  commit({ ...s, time_entries: [...s.time_entries, t],
    activity: logged(s, job_id, j.division_id, whoName(s, byId), `Time added: ${hours} hr ${t.kind.replace('_', ' ')} for ${whoName(s, t.profile_id)}`) })
}

export const deleteTimeEntry = (id) => commit({ ...state, time_entries: state.time_entries.filter((t) => t.id !== id) })

// ── pay ─────────────────────────────────────────────────────────────

// Approve or pay a person's week: every pay item of theirs in the range.
export function setPayStatus(division_id, profile_id, monday, sunday, status) {
  const s = state
  const from = status === 'approved' ? ['due'] : ['due', 'approved']
  commit({ ...s, pay_items: s.pay_items.map((p) =>
    p.division_id === division_id && p.profile_id === profile_id && p.earned && p.earned >= monday && p.earned <= sunday && from.includes(p.status) ? { ...p, status } : p) })
}

// The division's pay rules (45% / 50% / 100% capped).
export function setDivisionPay(division_id, patch) {
  commit({ ...state, divisions: state.divisions.map((d) =>
    d.id === division_id ? { ...d, settings: { ...d.settings, pay: { ...(d.settings.pay || {}), ...patch } } } : d) })
}

export function setTemplate(division_id, key, patch) {
  commit({ ...state, divisions: state.divisions.map((d) => d.id === division_id
    ? { ...d, settings: { ...d.settings, templates: { ...d.settings.templates, [key]: { ...(d.settings.templates?.[key] || {}), ...patch } } } } : d) })
}

export function setCompany(division_id, patch) {
  commit({ ...state, divisions: state.divisions.map((d) => d.id === division_id
    ? { ...d, settings: { ...d.settings, company: { ...(d.settings.company || {}), ...patch } } } : d) })
}

export function setDivisionSetting(division_id, key, value) {
  commit({ ...state, divisions: state.divisions.map((d) => (d.id === division_id ? { ...d, settings: { ...d.settings, [key]: value } } : d)) })
}

// ── materials ───────────────────────────────────────────────────────

export function addMaterial(job_id, fields, byId) {
  const s = state
  const j = s.jobs.find((x) => x.id === job_id)
  if (!j) return
  const m = { id: uid(), job_id, division_id: j.division_id, profile_id: byId, source: 'office', qty: 1, ...fields, created_at: now() }
  commit({ ...s, materials: [...s.materials, m],
    activity: logged(s, job_id, j.division_id, whoName(s, byId), `Material added: ${m.description}`) })
}

export const deleteMaterial = (id) => commit({ ...state, materials: state.materials.filter((m) => m.id !== id) })

// ── the report ──────────────────────────────────────────────────────
// Field: files the Leak Detection Report. Nothing financial here.
export function submitReport(job_id, report, byId) {
  const s = state
  const j = s.jobs.find((x) => x.id === job_id)
  if (!j) return
  const d = divisionOf(s, j.division_id)
  const { photos, materials: _m, hours: _h, tracer_gas: _t, out_of_hours: _o, ...rest } = report
  const prior = s.reports.find((r) => r.job_id === job_id) || {}
  commit({
    ...s,
    photos: [...s.photos.filter((ph) => !(ph.job_id === job_id && ph.step !== 'receipts')), ...(photos || []).map((ph) => ({ ...ph, job_id, division_id: d.id }))],
    reports: [...s.reports.filter((r) => r.job_id !== job_id), { ...prior, ...rest, job_id, division_id: d.id, by: byId, submitted_at: now(), signed_at: now() }],
    activity: logged(s, job_id, d.id, whoName(s, byId), report.leak_found === 'yes' ? 'Report filed - leak found' : 'Report filed - no leak found'),
  })
}

// Field: the job sheet - hours, gas, materials, receipts. Raises the invoice
// and writes the pay item. Needs the report filed first.
export function submitSheet(job_id, sheet, byId) {
  const s = state
  const j = s.jobs.find((x) => x.id === job_id)
  if (!j) return
  const prior = s.reports.find((r) => r.job_id === job_id)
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
  const d = divisionOf(s, j.division_id)
  const named = sheet.visit_id ? visits.find((v) => v.id === sheet.visit_id && v.profile_id === byId) : null
  const today = named?.date || todayISO()
  const visits = (s.visits || []).filter((v) => v.job_id === job_id).sort((a, b) => a.day_no - b.day_no)
  const open = s.time_entries.find((t) => t.job_id === job_id && t.profile_id === byId && t.kind === 'on_site' && !t.end)
  const editing = named || (!open && visits.find((v) => v.date === today && v.profile_id === byId)) || null
  const editingInv = editing?.invoice_id ? s.invoices.find((i) => i.id === editing.invoice_id) : null
  if (editingInv?.status === 'paid') throw new Error('Today has been paid, so the sheet is locked. Ask the office if something needs changing.')
  const daily = j.invoice_each_day !== false
  const day_no = editing ? editing.day_no : visits.length + 1
  const multiDay = !complete || day_no > 1
  const rate = (match) => s.rates.find((r) => r.division_id === d.id && r.description.includes(match))
  const standard = rate('hourly')?.unit_price ?? 0
  const ooh = rate('Out-of-hours')?.unit_price
  const gas = rate('Tracer')?.unit_price ?? 0
  const hours = Number(sheet.hours) || 0
  const ooh_hours = Number(sheet.ooh_hours) || 0
  const tracer_bottles = Math.max(0, Math.round(Number(sheet.tracer_bottles) || 0))
  if (!(hours + ooh_hours > 0)) throw new Error('Put in the hours on site.')
  const oohRate = ooh ?? standard
  const tracer_price = tracer_bottles > 0 && sheet.tracer_price !== '' && sheet.tracer_price != null && Number(sheet.tracer_price) !== gas ? Number(sheet.tracer_price) : null
  const gasEach = tracer_price ?? gas

  const arrived_at = sheet.arrived_at || open?.start || prior?.arrived_at || nowHHMM()
  const left_at = sheet.left_at || nowHHMM()
  const visit_id = editing?.id || uid()
  const visit = { id: visit_id, job_id, division_id: d.id, profile_id: byId, day_no, date: today, arrived_at, left_at, hours, ooh_hours, tracer_gas: tracer_bottles > 0, tracer_bottles, tracer_price, out_of_hours: ooh_hours > 0, helper_id, helper_hours, helper_ooh_hours,
    summary: (sheet.summary || '').trim() || null, office_notes: sheet.office_notes || null, continues: !complete, next_date: complete ? null : sheet.next_date, next_time: complete ? null : (sheet.next_time || j.scheduled_time || null), invoice_id: editing?.invoice_id || null, submitted_at: now() }

  let time_entries = s.time_entries.filter((t) => t.visit_id !== visit_id && t !== open)
  time_entries.push(entry({ ...(open || { date: today }), job_id, division_id: d.id, profile_id: byId, start: arrived_at, end: left_at, hours: hours + ooh_hours, out_of_hours: ooh_hours > 0, source: 'report', visit_id }))
  if (helper_id) time_entries.push(entry({ date: today, job_id, division_id: d.id, profile_id: helper_id, start: null, end: null, hours: helper_hours + helper_ooh_hours, out_of_hours: helper_ooh_hours > 0, note: 'Second engineer', source: 'report', visit_id }))
  const mats = (sheet.materials || []).filter((m) => m.description).map((m) => ({ id: uid(), job_id, division_id: d.id, profile_id: byId, source: 'report', visit_id, created_at: now(), description: m.description, supplier: m.supplier || '', qty: Number(m.qty) || 1, unit_cost: Number(m.unit_cost) || 0 }))
  const materials = [...s.materials.filter((m) => m.visit_id !== visit_id), ...mats]
  const photos = [...s.photos.filter((ph) => !(ph.step === 'receipts' && ph.visit_id === visit_id)), ...(sheet.receipts || []).map((ph) => ({ ...ph, step: 'receipts', job_id, division_id: d.id, visit_id }))]

  const matsCost = mats.reduce((t, m) => t + m.qty * m.unit_cost, 0)
  const pay = computePay(d, { hours, hourly: standard, ooh_hours, ooh_hourly: oohRate, gas: tracer_bottles * gasEach, materials_cost: matsCost })
  const mine = (p) => p.visit_id === visit_id && p.profile_id === byId
  const existingPay = (s.pay_items || []).find(mine)
  let pay_items = s.pay_items || []
  if (pay && (!existingPay || existingPay.status === 'held')) pay_items = [...pay_items.filter((p) => !mine(p)), { id: uid(), job_id, division_id: d.id, profile_id: byId, visit_id, date: today, earned: null, hours: hours + ooh_hours, ...pay, status: 'held', created_at: now() }]
  // the second engineer's pay for the day: their labour share, nothing else
  const other = (p) => p.visit_id === visit_id && p.profile_id !== byId
  if (!pay_items.some((p) => other(p) && p.status !== 'held')) {
    pay_items = pay_items.filter((p) => !other(p))
    const helperPay = helper_id ? computePay(d, { hours: helper_hours, hourly: standard, ooh_hours: helper_ooh_hours, ooh_hourly: oohRate, gas: 0, materials_cost: 0 }) : null
    if (helperPay) pay_items = [...pay_items, { id: uid(), job_id, division_id: d.id, profile_id: helper_id, visit_id, date: today, earned: null, hours: helper_hours + helper_ooh_hours, ...helperPay, status: 'held', created_at: now() }]
  }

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
    for (const m of vmats) out.push({ description: `Materials - ${m.description}`, qty: m.qty, unit: 'item', unit_price: pct == null ? m.unit_cost : Math.round(m.unit_cost * (1 + pct / 100) * 100) / 100, tbc: pct == null ? 'mark-up TBC' : null })
    return out
  }
  const summaryOf = (v, label) => (v.summary ? `${label}${v.summary}` : '')
  let lines = null, invVisit = null, notes = null
  if (daily) { lines = linesFor(visit, mats, multiDay ? dayLabel(visit) : ''); invVisit = visit_id; notes = summaryOf(visit, multiDay ? `Day ${day_no}, ${fmtDate(today)}: ` : '') }
  else if (complete) {
    const all = [...visits.filter((v) => v.id !== visit_id), visit].sort((a, b) => a.day_no - b.day_no)
    lines = all.flatMap((v) => linesFor(v, v.id === visit_id ? mats : materials.filter((m) => m.visit_id === v.id), all.length > 1 ? dayLabel(v) : ''))
    notes = all.map((v) => summaryOf(v, all.length > 1 ? `Day ${v.day_no}, ${fmtDate(v.date)}: ` : '')).filter(Boolean).join('\n')
  }
  let counters = s.counters, invoices = s.invoices, messages = s.messages
  const dayWord = multiDay ? `Day ${day_no} job sheet` : 'Job sheet'
  let activity = logged(s, job_id, d.id, whoName(s, byId), `${dayWord} submitted - ${hours + ooh_hours} hr${ooh_hours ? ` (${ooh_hours} out of hours)` : ''}${helper_id ? ` + ${whoName(s, helper_id)} ${helper_hours + helper_ooh_hours} hr` : ''}${tracer_bottles ? `, tracer gas x${tracer_bottles}` : ''}${complete ? (multiDay ? ' - job complete' : '') : ` - return visit requested for ${fmtDay(sheet.next_date).toLowerCase()}, ${sheet.next_time || 'time TBC'} - office to book it in`}`)
  if (lines) {
    const priorInv = s.invoices.find((i) => i.job_id === job_id && i.status !== 'paid' && (invVisit ? i.visit_id === invVisit : !i.visit_id))
    let invoice
    if (auto) {
      const n = priorInv?.number ? s.counters.invoice : s.counters.invoice + 1
      counters = { ...s.counters, invoice: n }
      invoice = { id: priorInv?.id || uid(), job_id, division_id: d.id, visit_id: invVisit, notes, lines, status: 'raised', auto: true, number: priorInv?.number || `INV-${d.settings.job_prefix}-${String(n).padStart(4, '0')}`, raised_at: now(), paid_at: null }
    } else invoice = { id: priorInv?.id || uid(), job_id, division_id: d.id, visit_id: invVisit, notes, lines, status: 'draft', number: null, raised_at: null, paid_at: null }
    invoices = [...s.invoices.filter((i) => i.id !== invoice.id), invoice]
    if (invVisit) visit.invoice_id = invoice.id
    const totals = invoiceTotals(invoice, d.vat_rate)
    if (auto) {
      activity = [...activity, { id: uid(), job_id, division_id: d.id, at: now(), who: 'System', what: `Invoice ${invoice.number}${invVisit && multiDay ? ` for day ${day_no}` : ''} raised (${d.legal_entity}) and payment link sent - automatic` }]
      messages = sendMessage(s, j, 'invoice', { invoice_number: invoice.number, total: `£${totals.total.toFixed(2)}`, payment_link: `https://pay.hubb/${invoice.number.toLowerCase()}` })
    }
  } else if (!daily && !complete) {
    activity = [...activity, { id: uid(), job_id, division_id: d.id, at: now(), who: 'System', what: 'Not invoiced today - one invoice at the end of the job, as agreed with the customer' }]
  }
  const pastDay = Boolean(named) && visits.some((v) => v.day_no > named.day_no)
  const jobPatch = pastDay ? {} : complete ? { status: auto ? 'invoiced' : 'surveyed', return_requested: false, return_date: null, return_time: null } : { status: 'booked', scheduled_date: null, scheduled_time: null, return_requested: true, return_date: sheet.next_date, return_time: sheet.next_time || null }
  commit({
    ...s, time_entries, materials, photos, counters, pay_items, activity, invoices, messages,
    visits: [...(s.visits || []).filter((v) => v.id !== visit_id), visit],
    jobs: s.jobs.map((x) => (x.id === job_id ? { ...x, ...jobPatch } : x)),
    reports: s.reports.map((r) => (r.job_id === job_id ? { ...r, hours: hours + ooh_hours, tracer_gas: tracer_bottles > 0, out_of_hours: ooh_hours > 0, office_notes: sheet.office_notes || r.office_notes, sheet_submitted_at: now() } : r)),
  })
}

export function raiseInvoice(job_id, byId) {
  const s = state
  const j = s.jobs.find((x) => x.id === job_id)
  const d = divisionOf(s, j?.division_id)
  if (!j || !d || !isInvoiceable(d.slug, j.status)) return
  const n = s.counters.invoice + 1
  const number = `INV-${d.settings.job_prefix}-${String(n).padStart(4, '0')}`
  let inv = s.invoices.find((i) => i.job_id === job_id && i.status === 'draft')
  if (!inv) inv = { id: uid(), job_id, division_id: d.id, lines: [], paid_at: null }
  commit({
    ...s, jobs: s.jobs.map((x) => (x.id === job_id ? { ...x, status: 'invoiced' } : x)),
    invoices: [...s.invoices.filter((i) => i.id !== inv.id), { ...inv, number, status: 'raised', raised_at: now() }],
    counters: { ...s.counters, invoice: n },
    activity: logged(s, job_id, d.id, whoName(s, byId), `Invoice ${number} raised in ${d.legal_entity}`),
  })
}

// Payment lands (real version: the Stripe / Xero payment webhook). For a
// time-and-materials division this one event does two things:
//   1. emails the held report to the customer, and
//   2. releases the engineer's pay for the job into the next pay run.
// Neither happens before the customer has paid.
export function markPaid(invoice_id, byId, via, extra = {}) {
  const s = state
  const inv = s.invoices.find((i) => i.id === invoice_id)
  const j = inv && s.jobs.find((x) => x.id === inv.job_id)
  if (!j) return
  const d = divisionOf(s, j.division_id)
  const auto = d.settings.billing === 'time_and_materials'
  const held = (s.pay_items || []).filter((p) => p.job_id === j.id && p.status === 'held' && (inv.visit_id ? p.visit_id === inv.visit_id : true))
  const others = s.invoices.filter((i) => i.job_id === j.id && i.id !== inv.id && i.status === 'raised')
  const jobDone = !['booked', 'on_site'].includes(j.status)
  const allPaid = jobDone && others.length === 0
  const report = s.reports.find((r) => r.job_id === j.id)
  let activity = logged(s, j.id, j.division_id, byId ? whoName(s, byId) : 'Stripe', `Payment received${via === 'card_machine' ? ' on the card machine' : ''}${inv.number ? ` for ${inv.number}` : ''}`)
  const sys = (what) => ({ id: uid(), job_id: j.id, division_id: j.division_id, at: now(), who: 'System', what })
  if (allPaid && auto && report) activity = [...activity, sys(`Report emailed to ${j.customer_email || 'the customer'} - automatic on payment`)]
  else if (jobDone && others.length) activity = [...activity, sys(`${others.length} invoice${others.length === 1 ? '' : 's'} still outstanding on this job - report goes out when they are paid`)]
  for (const h of held) activity = [...activity, sys(`${whoName(s, h.profile_id)}'s £${h.total.toFixed(2)} for ${inv.visit_id ? 'this day' : 'this job'} released for the next pay run`)]
  const heldIds = new Set(held.map((h) => h.id))
  commit({ ...s,
    jobs: s.jobs.map((x) => (x.id === j.id && allPaid ? { ...x, status: auto ? 'report_sent' : 'paid' } : x)),
    invoices: s.invoices.map((i) => (i.id === inv.id ? { ...i, status: 'paid', paid_at: now(), paid_via: via || (byId ? 'manual' : 'stripe') } : i)),
    reports: allPaid && auto ? s.reports.map((r) => (r.job_id === j.id ? { ...r, sent_at: now(), sent_to: j.customer_email } : r)) : s.reports,
    photos: extra.receipt?.data ? [...(s.photos || []), { ...extra.receipt, step: 'card_receipt', job_id: j.id, division_id: j.division_id, caption: inv.number || '', visit_id: inv.visit_id || null }] : s.photos,
    pay_items: (s.pay_items || []).map((p) => (heldIds.has(p.id) ? { ...p, status: 'due', earned: todayISO() } : p)),
    messages: allPaid && auto && report ? sendMessage(s, j, 'report') : s.messages,
    activity })
}

export function upsertRate(rate) {
  const s = state
  const exists = s.rates.some((r) => r.id === rate.id)
  commit({ ...s, rates: exists ? s.rates.map((r) => (r.id === rate.id ? { ...r, ...rate } : r)) : [...s.rates, { id: uid(), ...rate }] })
}
export const deleteRate = (id) => commit({ ...state, rates: state.rates.filter((r) => r.id !== id) })

export function addPerson({ division_id: _d, division_ids: _ds, role: _r, ...fields }) {
  const p = { id: uid(), is_group_owner: false, ...fields }
  commit({ ...state, people: [...state.people, p] })
  return p
}

export function updatePerson({ profile_id, full_name, email, phone, active }) {
  commit({ ...state, people: state.people.map((p) => p.id === profile_id ? { ...p, ...(full_name ? { full_name } : {}), ...(email ? { email } : {}), ...(phone !== undefined ? { phone } : {}), ...(active === true || active === false ? { active } : {}) } : p) })
  return { ok: true }
}
export function setMembership(division_id, profile_id, role) {
  const s = state
  const cur = s.members.find((m) => m.division_id === division_id && m.profile_id === profile_id)
  const rest = s.members.filter((m) => m !== cur)
  commit({ ...s, members: role ? [...rest, { division_id, profile_id, role }] : rest })
}

export function addDivision({ name, legal_entity, accent, field_label, job_prefix }) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
  const id = slug.slice(0, 12)
  const d = { id, slug, name, legal_entity, accent, vat_rate: 20, active: true,
    settings: { job_prefix, field_role: 'engineer', field_label, report_label: `${name} Report`, billing: 'time_and_materials', materials_markup_pct: null,
      pay: { labour_share_pct: null, gas_share_pct: null, materials_reimburse_pct: 100, materials_cap: null } } }
  const integrations = ['xero', 'ghl', 'stripe', 'whatsapp'].map((provider) => ({ division_id: id, provider, connected: false, account: null, note: 'Connect when the division goes live' }))
  commit({ ...state, divisions: [...state.divisions, d], integrations: [...state.integrations, ...integrations], counters: { ...state.counters, [id]: 0 } })
  return d
}

export function setIntegration(division_id, provider, connected) {
  const s = state
  const d = divisionOf(s, division_id)
  commit({ ...s, integrations: s.integrations.map((i) => i.division_id === division_id && i.provider === provider
    ? { ...i, connected, account: connected ? d.legal_entity : null, note: connected ? '' : i.note } : i) })
}

export function addNote({ division_id, job_id = null, customer_key = null, body, visibility = 'office' }, byId) {
  commit({ ...state, notes: [...(state.notes || []), { id: uid(), division_id, job_id, customer_key, author_id: byId, visibility, body, at: now() }] })
}
export const deleteNote = (id) => commit({ ...state, notes: (state.notes || []).filter((n) => n.id !== id) })

export function rememberDivision() {}

export function resetDemo() { commit(seed()) }

// ── timesheets (demo) ───────────────────────────────────────────────
export async function publishTimesheets(division_id, month, profile_id) {
  const s = state, have = s.timesheets || []
  const inMonth = (x) => x.division_id === division_id && x.date.slice(0, 7) === month.slice(0, 7)
  const people = profile_id ? [profile_id] : [...new Set([...(s.time_entries || []).filter((t) => inMonth(t) && t.hours != null), ...(s.pay_items || []).filter((p) => inMonth(p) && !p.job_id)].map((t) => t.profile_id))]
  const rows = people.filter((p) => !have.some((t) => t.division_id === division_id && t.profile_id === p && t.month === month)).map((p) => ({ id: `ts-${p}-${month}`, division_id, profile_id: p, month, status: 'published', published_at: new Date().toISOString() }))
  commit({ ...s, timesheets: [...have, ...rows] }); return { ok: true, published: rows.length }
}
const patchTimesheet = (id, patch) => commit({ ...state, timesheets: (state.timesheets || []).map((t) => (t.id === id ? { ...t, ...patch } : t)) })
export async function sendTimesheet(id) { patchTimesheet(id, { status: 'sent', sent_at: new Date().toISOString() }); return { ok: true } }
export async function answerTimesheet(id, action, note) { patchTimesheet(id, { status: action === 'confirm' ? 'confirmed' : 'queried', answered_at: new Date().toISOString(), engineer_note: note || null }); return { ok: true } }
export async function editTimeEntry({ id, start_time, end_time, note, hours }) {
  commit({ ...state, time_entries: state.time_entries.map((t) => (t.id === id ? { ...t, start: start_time || null, end: end_time || null, note: note || null, hours: !t.visit_id && hours != null && hours !== '' ? Number(hours) || 0 : t.hours } : t)) }); return { ok: true }
}
export async function editPayDay({ id, note, hours, amount }) {
  commit({ ...state, pay_items: state.pay_items.map((p) => (p.id === id ? { ...p, note, hours: Number(hours) || 0, ...(amount != null && amount !== '' ? { labour: Number(amount), total: Number(amount) } : {}) } : p)) }); return { ok: true }
}

// ── works (demo) ────────────────────────────────────────────────────
export async function updateWorks(job_id, patch) { commit({ ...state, jobs: state.jobs.map((j) => (j.id === job_id ? { ...j, ...patch } : j)) }) }
export async function addOrderMaterial(job_id, f, byId) {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  commit({ ...state, materials: [...(state.materials || []), { id: `m-${Date.now()}`, job_id, division_id: j.division_id, profile_id: byId, description: f.description, supplier: f.supplier || '', qty: Number(f.qty) || 1, unit_cost: Number(f.unit_cost) || 0, source: 'office', status: f.status || 'to_order', needed_by: f.needed_by || null, note: f.note || null, created_at: new Date().toISOString() }] })
}
export async function setMaterial(id, patch) { commit({ ...state, materials: state.materials.map((m) => (m.id === id ? { ...m, ...patch } : m)) }) }
export async function submitWorksDay(job_id, form, byId) {
  const j = state.jobs.find((x) => x.id === job_id); if (!j) return
  const visits = state.visits.filter((v) => v.job_id === job_id); const today = todayISO(); const complete = Boolean(form.complete)
  const v = { id: uid(), job_id, division_id: j.division_id, profile_id: byId, day_no: visits.length + 1, date: today, arrived_at: form.arrived_at || '08:00', left_at: form.left_at || nowHHMM(), hours: Number(form.hours) || 0, ooh_hours: 0, tracer_bottles: 0, summary: form.summary, percent_complete: complete ? 100 : Number(form.percent) || 0, continues: !complete, submitted_at: new Date().toISOString() }
  commit({ ...state, visits: [...state.visits, v], time_entries: state.time_entries.map((t) => (t.job_id === job_id && t.profile_id === byId && !t.end ? { ...t, end: v.left_at, hours: v.hours, visit_id: v.id } : t)), jobs: state.jobs.map((x) => (x.id === job_id ? { ...x, percent_complete: v.percent_complete, status: complete ? 'works_complete' : 'in_progress' } : x)) })
}

export const CLOSE_REASONS = [['done_ghl', 'Completed - invoiced in GHL', 'closed'], ['no_show', 'No show / no access', 'closed'], ['error', 'Booked in error / duplicate', 'closed'], ['customer_cancelled', 'Cancelled by the customer', 'cancelled']]
export async function closeJob() { return { ok: true, demo: true } }
