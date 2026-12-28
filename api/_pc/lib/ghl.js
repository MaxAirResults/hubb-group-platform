// GoHighLevel (LeadConnector v2) client — server-side only (Vercel functions).
const BASE = 'https://services.leadconnectorhq.com'

function cfg() {
  const token = process.env.GHL_PC_TOKEN
  const locationId = process.env.GHL_PC_LOCATION_ID
  if (!token || !locationId) throw new Error('GHL env not configured')
  return { token, locationId }
}

export async function ghl(path, { method = 'GET', body } = {}) {
  const { token } = cfg()
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Version: '2021-07-28',
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : {} } catch { data = { raw: text } }
  if (!res.ok) {
    const err = new Error(`GHL ${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

export function ghlLocationId() {
  return cfg().locationId
}

// Find an existing contact by phone/email, else create one. Returns contact id.
export async function findOrCreateContact({ phone, email, firstName, lastName }) {
  const locationId = cfg().locationId
  // Try lookup first (location disallows duplicates).
  if (email || phone) {
    try {
      const q = email || phone
      const d = await ghl(`/contacts/search/duplicate?locationId=${locationId}&${email ? 'email=' + encodeURIComponent(email) : 'number=' + encodeURIComponent(phone)}`)
      if (d?.contact?.id) return d.contact.id
    } catch { /* fall through to create */ }
  }
  try {
    const d = await ghl('/contacts/', {
      method: 'POST',
      body: { locationId, phone, email, firstName, lastName },
    })
    return d.contact.id
  } catch (e) {
    // Duplicate — GHL returns the existing contactId in meta.
    const existing = e.data?.meta?.contactId
    if (existing) return existing
    throw e
  }
}

export async function setContactFields(contactId, customFields) {
  return ghl(`/contacts/${contactId}`, { method: 'PUT', body: { customFields } })
}

export async function upsertOpportunity({ id, ...fields }) {
  const locationId = cfg().locationId
  if (id) {
    const d = await ghl(`/opportunities/${id}`, { method: 'PUT', body: fields })
    return d.opportunity
  }
  const d = await ghl('/opportunities/', { method: 'POST', body: { locationId, ...fields } })
  return d.opportunity
}

export async function sendMessage(body) {
  return ghl('/conversations/messages', { method: 'POST', body })
}

// Add a tag to a contact (fires any workflow triggered by that tag).
export async function addContactTag(contactId, tag) {
  return ghl(`/contacts/${contactId}/tags`, { method: 'POST', body: { tags: [tag] } })
}

// Remove a tag from a contact (so re-adding it can re-fire a tag workflow).
export async function removeContactTag(contactId, tag) {
  try { return await ghl(`/contacts/${contactId}/tags`, { method: 'DELETE', body: { tags: [tag] } }) } catch { return null }
}

// Is Meta's 24-hour WhatsApp window open (did the contact message us in the last
// 24h)? Free-form WhatsApp only delivers when it is. Uses the 2021-04-15
// conversations API version.
export async function whatsappWindowOpen(contactId) {
  try {
    if (!contactId) return false
    const { token, locationId } = cfg()
    const H = { Authorization: `Bearer ${token}`, Version: '2021-04-15', Accept: 'application/json' }
    const s = await (await fetch(`${BASE}/conversations/search?locationId=${locationId}&contactId=${contactId}`, { headers: H })).json()
    const c = s?.conversations?.[0]; if (!c) return false
    const m = await (await fetch(`${BASE}/conversations/${c.id}/messages?limit=15`, { headers: H })).json()
    const inbound = (m?.messages?.messages || m?.messages || []).find((x) => x.direction === 'inbound')
    if (!inbound?.dateAdded) return false
    const ts = /^\d+$/.test(String(inbound.dateAdded)) ? Number(inbound.dateAdded) : new Date(inbound.dateAdded).getTime()
    return (Date.now() - ts) < 24 * 3600 * 1000
  } catch { return false }
}
