import { integration } from './integrations.js'

// GoHighLevel (LeadConnector v2), per division. Ported from
// hubb-survey-platform/api/_lib/ghl.js; the token and location now come from
// the division's integration row instead of env.
const BASE = 'https://services.leadconnectorhq.com'

export async function ghlFor(division_id) {
  const row = await integration(division_id, 'ghl')
  if (!row?.secret || !row?.external_id) throw Object.assign(new Error('GHL is not connected for this division'), { status: 503 })
  const token = row.secret, locationId = row.external_id, config = row.config || {}
  async function call(path, { method = 'GET', body } = {}) {
    const res = await fetch(`${BASE}${path}`, { method,
      headers: { Authorization: `Bearer ${token}`, Version: '2021-07-28', Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined })
    const text = await res.text()
    let data; try { data = text ? JSON.parse(text) : {} } catch { data = { raw: text } }
    if (!res.ok) throw Object.assign(new Error(`GHL ${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`), { status: res.status, data })
    return data
  }
  return {
    locationId, config, call,
    // Send a WhatsApp (or SMS) to a contact through the sub-account's conversations.
    sendMessage: ({ type = 'WhatsApp', contactId, message }) => call('/conversations/messages', { method: 'POST', body: { type, contactId, message } }),
    // Upcoming appointments on a calendar, as the reconciler reads them.
    events: (calendarId, startMs, endMs) => call(`/calendars/events?locationId=${locationId}&calendarId=${calendarId}&startTime=${startMs}&endTime=${endMs}`),
    contact: (id) => call(`/contacts/${id}`),
    // find-or-create by phone/email; used to text the team through the sub-account
    upsertContact: (body) => call('/contacts/upsert', { method: 'POST', body: { locationId, ...body } }),
    // Trigger a GHL workflow: write the variables onto the contact as custom
    // fields, then add the tag the workflow listens for (removing it first so a
    // repeat send re-fires). This is how the WhatsApp templates go out.
    customFields: () => call(`/locations/${locationId}/customFields`),
    createCustomField: (name) => call(`/locations/${locationId}/customFields`, { method: 'POST', body: { name, dataType: 'TEXT', placeholder: name } }),
    setFields: (contactId, customFields) => call(`/contacts/${contactId}`, { method: 'PUT', body: { customFields } }),
    addTag: (contactId, tag) => call(`/contacts/${contactId}/tags`, { method: 'POST', body: { tags: [tag] } }),
    removeTag: (contactId, tag) => call(`/contacts/${contactId}/tags`, { method: 'DELETE', body: { tags: [tag] } }).catch(() => null),
    // Appointments: read one (to copy its calendar, length and owner), book
    // another for the same contact (a return visit), or move one.
    appointment: (id) => call(`/calendars/events/appointments/${id}`),
    createAppointment: (body) => call('/calendars/events/appointments', { method: 'POST', body: { locationId, ...body } }),
    updateAppointment: (id, body) => call(`/calendars/events/appointments/${id}`, { method: 'PUT', body }),
    // GHL Invoicing: the customer-facing invoice lives here (email/text with a
    // Pay now link, GHL's own numbering, paid status).
    invoices: (limit = 1) => call(`/invoices/?altId=${locationId}&altType=location&limit=${limit}&offset=0`),
    invoice: (id) => call(`/invoices/${id}?altId=${locationId}&altType=location`),
    createInvoice: (body) => call('/invoices/', { method: 'POST', body: { altId: locationId, altType: 'location', ...body } }),
    updateInvoice: (id, body) => call(`/invoices/${id}`, { method: 'PUT', body: { altId: locationId, altType: 'location', ...body } }),
    deleteInvoice: (id) => call(`/invoices/${id}?altId=${locationId}&altType=location`, { method: 'DELETE' }),
    sendInvoice: (id, body) => call(`/invoices/${id}/send`, { method: 'POST', body: { altId: locationId, altType: 'location', liveMode: true, ...body } }),
    recordInvoicePayment: (id, body) => call(`/invoices/${id}/record-payment`, { method: 'POST', body: { altId: locationId, altType: 'location', ...body } }),
  }
}

// London wall-clock date + HH:MM -> ISO string with the right offset for that
// instant (GMT or BST), which is what GHL wants for startTime/endTime.
export function londonISO(date, time, addMinutes = 0) {
  const guess = new Date(`${date}T${time || '09:00'}:00Z`)
  const seen = toLondon(guess)
  const wanted = new Date(`${date}T${time || '09:00'}:00Z`).getTime()
  const got = new Date(`${seen.date}T${seen.time}:00Z`).getTime()
  const real = new Date(guess.getTime() - (got - wanted) + addMinutes * 60000)
  const offsetMin = Math.round((new Date(`${toLondon(real).date}T${toLondon(real).time}:00Z`).getTime() - real.getTime()) / 60000)
  const sign = offsetMin >= 0 ? '+' : '-', a = Math.abs(offsetMin)
  const local = new Date(real.getTime() + offsetMin * 60000).toISOString().slice(0, 19)
  return `${local}${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`
}

// The contact fields the platform writes before firing a WhatsApp workflow.
// Created in the sub-account on first use; ids cached in config.fields.
export const PLATFORM_FIELDS = {
  payment_link: 'Platform Payment Link', invoice_number: 'Platform Invoice Number', total: 'Platform Total',
  engineer: 'Platform Engineer', report_link: 'Platform Report Link', job_number: 'Platform Job Number', address: 'Platform Address',
}
export async function ensureFields(ghl, saveConfig) {
  const have = ghl.config.fields || {}
  if (Object.keys(PLATFORM_FIELDS).every((k) => have[k])) return have
  const existing = (await ghl.customFields())?.customFields || []
  const ids = { ...have }
  for (const [key, name] of Object.entries(PLATFORM_FIELDS)) {
    if (ids[key]) continue
    const f = existing.find((x) => x.name === name)
    ids[key] = f ? f.id : (await ghl.createCustomField(name))?.customField?.id
  }
  await saveConfig({ ...ghl.config, fields: ids })
  return ids
}

// GHL sends "2026-07-10T09:00:00" with NO offset but already London wall-clock,
// so take those components verbatim; handle offset ISO and "9:00 AM" too.
export function parseDateTime(startTime) {
  if (!startTime) return { date: null, time: null }
  const s = String(startTime).trim()
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (iso) {
    const hasTz = /[Zz]$|[+-]\d{2}:?\d{2}$/.test(s)
    if (!hasTz) return { date: `${iso[1]}-${iso[2]}-${iso[3]}`, time: `${iso[4]}:${iso[5]}` }
    return toLondon(new Date(s))
  }
  const t = s.match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/)
  if (t) {
    let h = parseInt(t[1], 10); const ap = (t[3] || '').toLowerCase()
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0
    return { date: null, time: `${String(h).padStart(2, '0')}:${t[2]}` }
  }
  return toLondon(new Date(s))
}
export function toLondon(d) {
  if (isNaN(d.getTime())) return { date: null, time: null }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}
