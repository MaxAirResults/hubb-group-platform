import { fmtDay, monthEnd, addDays } from '../lib/dates'
// Division-scoped reads. Every function takes a division id; `null` means the
// group owner's "All divisions" view. When Supabase lands, each of these
// becomes `supabase.from(...).eq('division_id', divisionId)` and the pages
// don't change - this file is the seam.

const scope = (rows, divisionId) =>
  divisionId ? rows.filter((r) => r.division_id === divisionId) : rows

export const jobsIn = (s, divisionId) => scope(s.jobs, divisionId)
export const ratesIn = (s, divisionId) => scope(s.rates, divisionId)
export const integrationsIn = (s, divisionId) => scope(s.integrations, divisionId)
export const invoicesIn = (s, divisionId) => scope(s.invoices, divisionId)

export const jobById = (s, id) => s.jobs.find((j) => j.id === id) || null
export const reportFor = (s, jobId) => s.reports.find((r) => r.job_id === jobId) || null
// Every invoice on a job, oldest first. A multi-day job has one per day
// unless the office agreed a single invoice at the end.
export const invoicesFor = (s, jobId) =>
  s.invoices.filter((i) => i.job_id === jobId && i.status !== 'void').sort((a, b) => (a.raised_at || a.created_at || '').localeCompare(b.raised_at || b.created_at || ''))
export const invoiceFor = (s, jobId) => invoicesFor(s, jobId).slice(-1)[0] || null
// The days on site, in order. Empty until the first job sheet is submitted.
export const visitsFor = (s, jobId) => (s.visits || []).filter((v) => v.job_id === jobId).sort((a, b) => a.day_no - b.day_no)
// A continuing job: at least one day done and the engineer is back for more.
export const isContinuing = (s, job) => ['booked', 'on_site'].includes(job?.status) && visitsFor(s, job.id).length > 0
export const invoiceOfVisit = (s, visit) => (visit?.invoice_id && s.invoices.find((i) => i.id === visit.invoice_id)) || null
export const activityFor = (s, jobId) =>
  s.activity.filter((a) => a.job_id === jobId).sort((a, b) => b.at.localeCompare(a.at))

export const divisionById = (s, id) => s.divisions.find((d) => d.id === id) || null
export const personById = (s, id) => s.people.find((p) => p.id === id) || null

// People in a division with the role they hold there. Group view: everyone.
export function teamIn(s, divisionId) {
  const members = divisionId ? s.members.filter((m) => m.division_id === divisionId) : s.members
  return members
    .map((m) => ({ ...m, person: personById(s, m.profile_id) }))
    .filter((m) => m.person)
}

export const fieldStaffIn = (s, divisionId) =>
  teamIn(s, divisionId).filter((m) => ['engineer', 'surveyor'].includes(m.role))

// Everyone who can be put on a job in this division: its own field staff
// first, then field staff from the other teams (a Property Care surveyor as a
// labourer on a leak job, a leak engineer helping on a damp job). `home` says
// whether the division is their own; the office pickers label the rest.
export function crewFor(s, divisionId) {
  const own = fieldStaffIn(s, divisionId).map((m) => ({ ...m, home: true }))
  const seen = new Set(own.map((m) => m.profile_id))
  const others = s.members
    .filter((m) => m.division_id !== divisionId && ['engineer', 'surveyor'].includes(m.role) && !seen.has(m.profile_id) && divisionById(s, m.division_id)?.active)
    .filter((m, i, arr) => arr.findIndex((x) => x.profile_id === m.profile_id) === i)
    .map((m) => ({ ...m, person: personById(s, m.profile_id), home: false, from: divisionById(s, m.division_id)?.name }))
    .filter((m) => m.person && m.person.active !== false)
  // office people sometimes attend a job themselves (a director covering a day): pickable, labelled, last
  const seen2 = new Set([...own, ...others].map((m) => m.profile_id))
  const office = s.members
    .filter((m) => m.division_id === divisionId && ['admin', 'manager'].includes(m.role) && !seen2.has(m.profile_id))
    .map((m) => ({ ...m, person: personById(s, m.profile_id), home: true, office: true }))
    .filter((m) => m.person && m.person.active !== false && !m.person.is_group_owner)
  return [...own, ...others, ...office]
}
export const crewLabel = (m) => `${m.person.full_name}${m.person.pay_type === 'day_rate' ? ' (day rate)' : ''}${m.office ? ' · office' : ''}${m.home ? '' : ` · ${m.from}`}`

// The day's run for the WhatsApp group: one line per engineer, postcodes and
// times only. Unassigned jobs last so the office sees the gap.
export function runSheet(s, divisionId, date) {
  const jobs = jobsIn(s, divisionId).filter((j) => jobOnDay(j, date) && ['booked', 'on_site', 'works_booked', 'in_progress', 'snagging'].includes(j.status))
    .sort((a, b) => (a.scheduled_time || '').localeCompare(b.scheduled_time || ''))
  const byPerson = new Map()
  for (const j of jobs) {
    const ids = [j.assigned_to, j.helper_id].filter(Boolean)
    if (!ids.length) { byPerson.set('', [...(byPerson.get('') || []), j]); continue }
    for (const id of ids) byPerson.set(id, [...(byPerson.get(id) || []), j])
  }
  const line = (j) => `${j.postcode || j.address || '?'}${j.scheduled_time ? ` ${j.scheduled_time}` : ''}${isContinuing(s, j) ? ` (day ${visitsFor(s, j.id).length + 1})` : ''}`
  const rows = [...byPerson.entries()].filter(([id]) => id).map(([id, js]) => ({ id, name: personById(s, id)?.full_name?.split(' ')[0] || 'Engineer', jobs: js, text: `${personById(s, id)?.full_name?.split(' ')[0] || 'Engineer'}: ${js.map(line).join(', ')}` }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const unassigned = byPerson.get('') || []
  const d = new Date(`${date}T00:00:00`)
  const title = `${divisionById(s, divisionId)?.name || 'HUBB'} - ${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`
  const text = [title, ...rows.map((r) => r.text), ...(unassigned.length ? [`Unassigned: ${unassigned.map(line).join(', ')}`] : [])].join('\n')
  return { title, rows, unassigned, jobs, text }
}

export const membershipsOf = (s, profileId) => s.members.filter((m) => m.profile_id === profileId)

// The role a person holds in a division. A group owner is admin everywhere -
// exactly how `is_group_owner()` will behave inside RLS.
export function roleIn(s, person, divisionId) {
  if (!person) return null
  const m = s.members.find((x) => x.profile_id === person.id && x.division_id === divisionId)
  if (m) return m.role
  return person.is_group_owner ? 'admin' : null
}

export function invoiceTotals(inv, vatRate = 20) {
  const subtotal = (inv?.lines || []).reduce((t, l) => t + (Number(l.qty) || 0) * (Number(l.unit_price) || 0), 0)
  const vat = Math.round(subtotal * vatRate) / 100
  return { subtotal, vat, total: subtotal + vat }
}

// ── time, materials, pay ────────────────────────────────────────────
//
// Time entries are ON-SITE time only (clock-on to submit): what the customer
// is charged for. Pay is not hours × a rate - it is the engineer's share of
// what was invoiced on the job (division.settings.pay), recorded as one
// pay item per submitted job.

export const timeEntriesFor = (s, jobId) =>
  (s.time_entries || []).filter((t) => t.job_id === jobId).sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')))

export const materialsFor = (s, jobId) => (s.materials || []).filter((m) => m.job_id === jobId)

// The running clock: an on-site entry that hasn't been closed.
export const openEntryFor = (s, jobId, profileId) =>
  (s.time_entries || []).find((t) => t.job_id === jobId && t.profile_id === profileId && t.kind === 'on_site' && t.start && !t.end) || null

export const payRulesOf = (division) => division?.settings?.pay || null

export function materialSell(m, division) {
  const pct = division?.settings?.materials_markup_pct
  const cost = (Number(m.qty) || 0) * (Number(m.unit_cost) || 0)
  return pct == null ? cost : cost * (1 + pct / 100)
}

// The engineer's pay for a job, from the invoice lines and the materials at
// cost. Used by submitReport to write the pay item, and by the report form to
// show the engineer what they'll earn.
export function computePay(division, { hours, hourly, ooh_hours = 0, ooh_hourly = hourly, gas, materials_cost }) {
  const r = payRulesOf(division)
  if (!r) return null
  const labour = round2(((hours || 0) * hourly + (ooh_hours || 0) * ooh_hourly) * (r.labour_share_pct / 100))
  const gasPay = round2((gas || 0) * (r.gas_share_pct / 100))
  const matsFull = round2((materials_cost || 0) * (r.materials_reimburse_pct / 100))
  const capped = r.materials_cap != null && matsFull > r.materials_cap
  const materials = capped ? r.materials_cap : matsFull
  return { labour, gas: gasPay, materials, materials_cost: materials_cost || 0, capped, total: round2(labour + gasPay + materials) }
}
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

export const payItemsFor = (s, jobId) => (s.pay_items || []).filter((p) => p.job_id === jobId)
// The job's pay items added up (one per day on site), with one overall status.
export function payItemFor(s, jobId) {
  const items = payItemsFor(s, jobId)
  if (!items.length) return null
  const sum = (k) => items.reduce((t, p) => t + (Number(p[k]) || 0), 0)
  const status = items.every((p) => p.status === 'paid') ? 'paid' : items.some((p) => p.status === 'held') ? 'held' : items.every((p) => p.status === 'approved') ? 'approved' : 'due'
  return { items, hours: sum('hours'), labour: sum('labour'), gas: sum('gas'), materials: sum('materials'), materials_cost: sum('materials_cost'), total: sum('total'), capped: items.some((p) => p.capped), status }
}

// What a job earns, what the engineer takes, what's left - the margin line.
export function jobCosts(s, job) {
  const d = divisionById(s, job.division_id)
  const entries = timeEntriesFor(s, job.id).filter((t) => t.hours)
  const onsite_hours = entries.reduce((t, e) => t + e.hours, 0)
  const mats = materialsFor(s, job.id)
  const materials_cost = mats.reduce((t, m) => t + (Number(m.qty) || 0) * (Number(m.unit_cost) || 0), 0)
  const materials_billed = mats.reduce((t, m) => t + materialSell(m, d), 0)
  const revenue = invoicesFor(s, job.id).filter((i) => i.status !== 'draft').reduce((t, i) => t + invoiceTotals(i, d.vat_rate).subtotal, 0)
  const pay = payItemFor(s, job.id)
  const engineer_pay = pay?.total || 0
  return { onsite_hours, materials_cost, materials_billed, revenue, pay, engineer_pay, margin: revenue - engineer_pay }
}

// Pay rows: one per (person, division) for a period, from the pay items the
// customer has PAID for in that period (`earned`). A job the customer hasn't
// paid for yet is "held" - see heldPayItems - and earns nothing until they do.
export function payRows(s, divisionId, start, end) {
  const items = (s.pay_items || []).filter((p) => p.earned && p.earned >= start && p.earned <= end && (!divisionId || p.division_id === divisionId))
  const groups = new Map()
  for (const p of items) {
    const k = `${p.division_id}:${p.profile_id}`
    if (!groups.has(k)) groups.set(k, { division: divisionById(s, p.division_id), person: personById(s, p.profile_id), profile_id: p.profile_id, division_id: p.division_id, items: [] })
    groups.get(k).items.push(p)
  }
  const sum = (arr, k) => arr.reduce((t, x) => t + (x[k] || 0), 0)
  return [...groups.values()].map((g) => ({
    ...g, hours: sum(g.items, 'hours'), labour: sum(g.items, 'labour'), gas: sum(g.items, 'gas'), materials: sum(g.items, 'materials'), total: sum(g.items, 'total'),
    status: g.items.every((p) => p.status === 'paid') ? 'paid' : g.items.every((p) => p.status !== 'due') ? 'approved' : 'due',
  })).sort((a, b) => (a.person?.full_name || '').localeCompare(b.person?.full_name || ''))
}

export const heldPayItems = (s, divisionId) =>
  (s.pay_items || []).filter((p) => p.status === 'held' && (!divisionId || p.division_id === divisionId))
    .map((p) => ({ ...p, job: jobById(s, p.job_id), person: personById(s, p.profile_id), visit: (s.visits || []).find((v) => v.id === p.visit_id) || null, invoice: s.invoices.find((i) => p.visit_id && i.visit_id === p.visit_id) || invoiceFor(s, p.job_id) }))

// ── messages, customers, invoices ───────────────────────────────────

export const messagesFor = (s, jobId) => (s.messages || []).filter((m) => m.job_id === jobId).sort((a, b) => b.at.localeCompare(a.at))
export const photosFor = (s, jobId) => (s.photos || []).filter((p) => p.job_id === jobId)

// {{placeholders}} in a template, filled from the job.
export function renderTemplate(text, ctx) {
  return String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (ctx[k] ?? ''))
}
renderTemplate.context = (s, job, extra = {}) => {
  const d = divisionById(s, job.division_id)
  const eng = personById(s, job.assigned_to)
  const date = job.scheduled_date ? new Date(`${job.scheduled_date}T00:00:00`) : null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const dateLabel = !date ? '' : date.getTime() === today.getTime() ? 'today' : date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  return {
    first_name: (job.customer_name || '').split(' ')[0], customer_name: job.customer_name, address: job.address, postcode: job.postcode,
    date: dateLabel, time: job.scheduled_time || '', engineer: eng?.full_name || 'our engineer', job_number: job.job_number,
    company_phone: d?.settings.company?.phone || '', company_email: d?.settings.company?.email || '', ...extra,
  }
}

// Customers are derived from jobs: same phone or email = same customer.
export function customersIn(s, divisionId) {
  const jobs = jobsIn(s, divisionId)
  const map = new Map()
  for (const j of jobs) {
    const key = (j.customer_email || j.customer_phone || j.customer_name).toLowerCase().replace(/\s+/g, '')
    if (!map.has(key)) map.set(key, { key, name: j.customer_name, phone: j.customer_phone, email: j.customer_email, source: j.source, jobs: [] })
    map.get(key).jobs.push(j)
  }
  return [...map.values()].map((c) => {
    const invs = c.jobs.flatMap((j) => invoicesFor(s, j.id))
    const d = divisionById(s, c.jobs[0].division_id)
    const billed = invs.filter((i) => i.status !== 'draft').reduce((t, i) => t + invoiceTotals(i, d.vat_rate).total, 0)
    const outstanding = invs.filter((i) => i.status === 'raised').reduce((t, i) => t + invoiceTotals(i, d.vat_rate).total, 0)
    const last = c.jobs.map((j) => j.scheduled_date || j.created_at.slice(0, 10)).sort().slice(-1)[0]
    return { ...c, billed, outstanding, last, addresses: [...new Set(c.jobs.map((j) => `${j.address}, ${j.postcode}`))] }
  }).sort((a, b) => (b.last || '').localeCompare(a.last || ''))
}

// Invoices with the job and age attached; `days` = days since raised.
export function invoiceList(s, divisionId) {
  const today = new Date()
  return invoicesIn(s, divisionId).filter((i) => i.status !== 'draft').map((i) => {
    const job = jobById(s, i.job_id)
    const d = divisionById(s, i.division_id)
    const days = i.raised_at ? Math.floor((today - new Date(i.raised_at)) / 86400000) : 0
    const visit = (s.visits || []).find((v) => v.id === i.visit_id) || null
    const multi = visitsFor(s, i.job_id).length > 1 || isContinuing(s, job)
    return { ...i, job, division: d, visit, dayLabel: visit && multi ? `Day ${visit.day_no}` : !visit && multi ? 'Whole job' : '', totals: invoiceTotals(i, d?.vat_rate), days, overdue: i.status === 'raised' && days > 7 }
  }).sort((a, b) => (b.raised_at || '').localeCompare(a.raised_at || ''))
}

// ── insights, notifications, exports ────────────────────────────────

// One month's numbers for a division (or the group): what came in, what was
// billed and paid, what the engineers took, what was left.
export function monthStats(s, divisionId, monthStart, monthEnd) {
  const inRange = (iso) => iso && iso.slice(0, 10) >= monthStart && iso.slice(0, 10) <= monthEnd
  const jobs = jobsIn(s, divisionId)
  const visits = (s.visits || []).filter((v) => inRange(v.date) && (!divisionId || v.division_id === divisionId))
  const done = jobs.filter((j) => visits.some((v) => v.job_id === j.id) || (s.reports || []).some((r) => r.job_id === j.id && inRange(r.submitted_at)))
  const invs = invoicesIn(s, divisionId).filter((i) => i.status !== 'draft' && inRange(i.raised_at))
  const vat = (i) => divisionById(s, i.division_id)?.vat_rate ?? 20
  const billed = invs.reduce((t, i) => t + invoiceTotals(i, vat(i)).subtotal, 0)
  const paid = invoicesIn(s, divisionId).filter((i) => i.status === 'paid' && inRange(i.paid_at)).reduce((t, i) => t + invoiceTotals(i, vat(i)).total, 0)
  const outstanding = invs.filter((i) => i.status === 'raised').reduce((t, i) => t + invoiceTotals(i, vat(i)).total, 0)
  const pay = (s.pay_items || []).filter((p) => (!divisionId || p.division_id === divisionId) && inRange(p.date))
  const engineerPay = pay.reduce((t, p) => t + p.total, 0)
  const hours = pay.reduce((t, p) => t + p.hours, 0)
  const matsCost = pay.reduce((t, p) => t + p.materials_cost, 0)
  const gas = visits.reduce((t, v) => t + (Number(v.tracer_bottles) || (v.tracer_gas ? 1 : 0)), 0)
  const byEngineer = Object.values(pay.reduce((acc, p) => {
    const k = p.profile_id
    acc[k] ||= { person: personById(s, k), jobIds: new Set(), jobs: 0, hours: 0, pay: 0, billed: 0 }
    if (p.job_id) acc[k].jobIds.add(p.job_id); acc[k].jobs = acc[k].jobIds.size; acc[k].hours += p.hours; acc[k].pay += p.total
    const inv = (p.visit_id && s.invoices.find((i) => i.visit_id === p.visit_id)) || (!p.visit_id ? invoiceFor(s, p.job_id) : null)
    if (inv) acc[k].billed += invoiceTotals(inv, vat(inv)).subtotal
    return acc
  }, {})).sort((a, b) => b.billed - a.billed)
  return { jobs: done.length, booked: jobs.filter((j) => j.scheduled_date && j.scheduled_date >= monthStart && j.scheduled_date <= monthEnd).length,
    billed, paid, outstanding, engineerPay, hours, matsCost, gas, margin: billed - engineerPay, byEngineer,
    avgHours: done.length ? hours / done.length : 0, avgInvoice: invs.length ? billed / invs.length : 0 }
}

// What needs someone's attention right now. Derived, not stored.
export function notificationsFor(s, profile, divisionId, isField) {
  const out = []
  const today = new Date().toISOString().slice(0, 10)
  if (isField) {
    for (const j of jobsIn(s, divisionId).filter((j) => j.assigned_to === profile.id)) {
      if (j.status === 'booked' && j.scheduled_date >= today) out.push({ id: `a-${j.id}`, tone: 'accent', text: `Assigned: ${j.customer_name}, ${j.postcode}`, sub: `${j.scheduled_date === today ? 'Today' : j.scheduled_date} ${j.scheduled_time || ''}`, to: `/field/job/${j.id}` })
      if (j.status === 'on_site' && j.scheduled_date < today) out.push({ id: `r-${j.id}`, tone: 'amber', text: `Job sheet not submitted: ${j.customer_name}`, sub: 'Submit it to raise the invoice', to: `/field/job/${j.id}/sheet` })
    }
    for (const p of (s.pay_items || []).filter((p) => p.profile_id === profile.id && p.status === 'due')) {
      const j = jobById(s, p.job_id)
      out.push({ id: `p-${p.id}`, tone: 'green', text: `£${p.total.toFixed(2)} released - ${j?.customer_name}`, sub: 'Customer paid. In the next pay run.', to: '/field/profile' })
    }
  } else {
    // Things the office has to do, most pressing first.
    for (const j of jobsIn(s, divisionId)) {
      if (j.return_requested) out.push({ id: `rv-${j.id}`, kind: 'return', job_id: j.id, tone: 'amber', text: `Return visit requested: ${j.customer_name}`, sub: `${personById(s, j.assigned_to)?.full_name || 'Engineer'} asks for ${j.return_date ? fmtDay(j.return_date).toLowerCase() : 'a date'} ${j.return_time || ''} - agree it with the customer and book it in`, to: `/office/job/${j.id}` })
      if (j.status === 'booked' && !j.assigned_to) out.push({ id: `u-${j.id}`, kind: 'assign', job_id: j.id, tone: 'amber', text: `Needs an engineer: ${j.customer_name}`, sub: `${j.scheduled_date === today ? 'Today' : j.scheduled_date} ${j.scheduled_time || ''} · ${j.postcode}`, to: '/office' })
      if (j.status === 'on_site' && j.scheduled_date < today) out.push({ id: `o-${j.id}`, kind: 'overdue_sheet', job_id: j.id, tone: 'amber', text: `Job sheet overdue: ${j.customer_name}`, sub: `${personById(s, j.assigned_to)?.full_name} was on site ${j.scheduled_date}`, to: `/office/job/${j.id}` })
    }
    for (const i of invoiceList(s, divisionId).filter((i) => i.overdue)) out.push({ id: `i-${i.id}`, kind: 'overdue_invoice', job_id: i.job_id, tone: 'red', text: `Overdue ${i.days}d: ${i.job?.customer_name} ${i.number}`, sub: `£${i.totals.total.toFixed(2)} - send a reminder`, to: '/office/invoices' })
  }
  return out
}

// What happened in the last day or so, for the office dashboard: sheets in,
// invoices out, payments taken, reports sent, return visits requested.
const RECENT = [
  [/^Payment received/, 'green', 'payment'],
  [/^Report emailed/, 'green', 'report'],
  [/^Invoice .* raised/, 'accent', 'invoice'],
  [/job sheet submitted/i, 'accent', 'sheet'],
  [/return visit booked/, 'accent', 'return_ok'],
  [/^On site - clocked on/, 'accent', 'on_site'],
  [/^Assigned /, 'accent', 'assigned'],
]
export function recentActivity(s, divisionId, hours = 36) {
  const since = new Date(Date.now() - hours * 3600000).toISOString()
  return (s.activity || [])
    .filter((a) => a.at >= since && (!divisionId || a.division_id === divisionId))
    .map((a) => { const m = RECENT.find(([re]) => re.test(a.what)); return m ? { ...a, tone: m[1], kind: m[2], job: jobById(s, a.job_id) } : null })
    .filter((a) => a && a.job)
    .sort((a, b) => b.at.localeCompare(a.at))
}

export function payRunCsv(rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['Engineer', 'Division', 'Jobs', 'Hours on site', 'Labour share', 'Gas share', 'Materials reimbursed', 'Total', 'Status']
  const lines = rows.map((r) => [r.person?.full_name, r.division?.name, r.items.length, r.hours, r.labour.toFixed(2), r.gas.toFixed(2), r.materials.toFixed(2), r.total.toFixed(2), r.status])
  return [head, ...lines].map((l) => l.map(esc).join(',')).join('\n')
}

// ── notes ───────────────────────────────────────────────────────────
// A customer is the same person across jobs when the phone or email matches.
export const customerKey = (job) => ((job?.customer_phone || '').replace(/\D/g, '') || (job?.customer_email || '').toLowerCase().trim() || (job?.customer_name || '').toLowerCase().trim())
export const jobNotes = (s, jobId) => (s.notes || []).filter((n) => n.job_id === jobId).sort((a, b) => b.at.localeCompare(a.at))
export const customerNotes = (s, job) => {
  const k = customerKey(job)
  return (s.notes || []).filter((n) => !n.job_id && n.customer_key === k && n.division_id === job.division_id).sort((a, b) => b.at.localeCompare(a.at))
}

// ── timesheets ──────────────────────────────────────────────────────
// A person's month in one division: every day recorded on a job (the time
// entries behind the job sheets and office corrections) and every non-job pay
// day. Read live; the timesheet row only holds the status. Mirrors
// timesheetData() in api/_lib/timesheet.js.
// office-only wording ('backfilled from GHL', 'corrected by the office') is not for the engineer's sheet
const cleanNote = (n) => String(n || '').replace(/^second engineer$/i, '').replace(/\s*-?\s*(backfilled from ghl|corrected by the office)/i, '').replace(/^(second engineer|labourer \(day rate\))\s*-?\s*$/i, '').trim() || null
export function timesheetRows(s, divisionId, profileId, month) {
  const end = monthEnd(month)
  const jobRows = (s.time_entries || []).filter((t) => t.division_id === divisionId && t.profile_id === profileId && t.date >= month && t.date <= end && t.hours != null).map((t) => {
    const v = t.visit_id ? (s.visits || []).find((x) => x.id === t.visit_id) : null
    const lead = v ? v.profile_id === profileId : true
    const r1 = v ? Number(lead ? v.hours : v.helper_hours) || 0 : t.out_of_hours ? 0 : Number(t.hours) || 0
    const r2 = v ? Number(lead ? v.ooh_hours : v.helper_ooh_hours) || 0 : t.out_of_hours ? Number(t.hours) || 0 : 0
    const j = s.jobs.find((x) => x.id === t.job_id)
    return { id: t.id, kind: 'job', date: t.date, start: t.start, end: t.end, hours: Number(t.hours) || 0, r1, r2, note: cleanNote(t.note), job: j, visit: v, role: v && !lead ? 'second' : 'lead' }
  })
  const dayRows = (s.pay_items || []).filter((p) => !p.job_id && p.division_id === divisionId && p.profile_id === profileId && p.date >= month && p.date <= end)
    .map((p) => ({ id: p.id, kind: 'day', date: p.date, hours: Number(p.hours) || 0, r1: Number(p.hours) || 0, r2: 0, note: p.note || 'Day', amount: Number(p.total) || 0, status: p.status }))
  const rows = [...jobRows, ...dayRows].sort((a, b) => a.date.localeCompare(b.date) || String(a.start || '').localeCompare(String(b.start || '')))
  const r = (n) => Math.round(n * 100) / 100
  return { rows, totals: { days: new Set(rows.map((x) => x.date)).size, hours: r(rows.reduce((t, x) => t + x.hours, 0)), r1: r(rows.reduce((t, x) => t + x.r1, 0)), r2: r(rows.reduce((t, x) => t + x.r2, 0)) } }
}
export const timesheetFor = (s, divisionId, profileId, month) =>
  (s.timesheets || []).find((t) => t.division_id === divisionId && t.profile_id === profileId && t.month === month) || null
// Everyone who should have a timesheet for the month: the division's field
// staff plus anyone else who recorded time there.
export function timesheetPeople(s, divisionId, month) {
  const end = monthEnd(month)
  const ids = new Set(fieldStaffIn(s, divisionId).map((m) => m.profile_id))
  for (const t of s.time_entries || []) if (t.division_id === divisionId && t.date >= month && t.date <= end && t.hours != null) ids.add(t.profile_id)
  for (const p of s.pay_items || []) if (!p.job_id && p.division_id === divisionId && p.date >= month && p.date <= end) ids.add(p.profile_id)
  for (const t of s.timesheets || []) if (t.division_id === divisionId && t.month === month) ids.add(t.profile_id)
  return [...ids].map((id) => personById(s, id)).filter(Boolean).sort((a, b) => a.full_name.localeCompare(b.full_name))
}

// ── works (Property Care) ───────────────────────────────────────────
// A works job runs from its start date for works_days days, so it sits on
// every one of those days on the schedule and in the crew's Today.
export const jobOnDay = (j, d) => Boolean(j.scheduled_date) && d >= j.scheduled_date && d < addDays(j.scheduled_date, Math.max(1, Number(j.works_days) || 1))
export const worksEnd = (j) => (j.scheduled_date ? addDays(j.scheduled_date, Math.max(1, Number(j.works_days) || 1) - 1) : null)
export const ORDER_STATUS = [['to_order', 'To order', 'amber'], ['ordered', 'Ordered', 'blue'], ['delivered', 'Delivered', 'cyan'], ['on_site', 'On site', 'green']]
// Materials the office has to get for a job (status set), as opposed to what the crew bought (status null).
export const orderListFor = (s, jobId) => (s.materials || []).filter((m) => m.job_id === jobId && m.status).sort((a, b) => (a.needed_by || '9').localeCompare(b.needed_by || '9') || (a.created_at || '').localeCompare(b.created_at || ''))
// Everything still to get across the division, grouped by job, soonest start first.
export function materialsToOrder(s, divisionId) {
  const rows = (s.materials || []).filter((m) => m.status && m.status !== 'on_site' && (!divisionId || m.division_id === divisionId))
  const groups = new Map()
  for (const m of rows) {
    const j = jobById(s, m.job_id); if (!j || ['paid', 'lost', 'cancelled'].includes(j.status)) continue
    if (!groups.has(j.id)) groups.set(j.id, { job: j, items: [] })
    groups.get(j.id).items.push(m)
  }
  return [...groups.values()].sort((a, b) => (a.job.scheduled_date || '9').localeCompare(b.job.scheduled_date || '9'))
}
export const scopeValue = (lines) => (lines || []).reduce((t, l) => t + (Number(l.qty) || 0) * (Number(l.unit_price) || 0), 0)
// Who can own a works job: the division's office people and its field staff.
export const ownersIn = (s, divisionId) => teamIn(s, divisionId).filter((m) => m.person && m.person.active !== false && !m.person.is_group_owner)
