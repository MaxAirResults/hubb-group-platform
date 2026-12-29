// Xero accounting integration — server-side only.
//
// OAuth2 with rotating refresh tokens. The connection (access token, rotating
// refresh token, tenant id) is persisted in the app_integrations table so any
// serverless invocation can read it and refresh it. Access tokens last ~30 min;
// we refresh a minute early. Never runs in the browser (service-role DB access,
// client secret). Nothing here is ever exposed to the client.

import { admin } from './supabaseAdmin.js'

const AUTH_URL = 'https://login.xero.com/identity/connect/authorize'
const TOKEN_URL = 'https://identity.xero.com/connect/token'
const CONNECTIONS_URL = 'https://api.xero.com/connections'
const API_BASE = 'https://api.xero.com/api.xro/2.0'
const PROVIDER = 'xero'

// Scopes: granular Accounting scopes (the broad accounting.transactions scope
// is rejected for apps created on/after 2 Mar 2026). We need invoices +
// payments + contacts to raise and settle invoices, settings.read to resolve
// the right accounts/tax rates, and offline_access for the refresh token.
export const XERO_SCOPES =
  'offline_access accounting.invoices accounting.payments accounting.contacts accounting.settings'

// UK defaults (overridable via env). Sales account 200, 20% VAT on income.
const SALES_ACCOUNT = process.env.XERO_SALES_ACCOUNT || '200'
const VAT_TAX_TYPE = process.env.XERO_VAT_TAX_TYPE || 'OUTPUT2' // 20% VAT on income (UK)

function creds() {
  const id = process.env.XERO_CLIENT_ID
  const secret = process.env.XERO_CLIENT_SECRET
  const redirect = process.env.XERO_REDIRECT_URI
  if (!id || !secret || !redirect) {
    const e = new Error('Xero is not configured (missing client id / secret / redirect URI).')
    e.status = 503
    throw e
  }
  return { id, secret, redirect }
}

export function isConfigured() {
  return !!(process.env.XERO_CLIENT_ID && process.env.XERO_CLIENT_SECRET && process.env.XERO_REDIRECT_URI)
}

// Step 1 of OAuth: the consent URL we send the user to.
// NB: build the query by hand with encodeURIComponent so the spaces between
// scopes become %20, not +. Xero's authorize endpoint does not treat + as a
// space in the scope list and rejects it as invalid_scope.
export function authorizeUrl(state) {
  const { id, redirect } = creds()
  const params = [
    ['response_type', 'code'],
    ['client_id', id],
    ['redirect_uri', redirect],
    ['scope', XERO_SCOPES],
    ['state', state || ''],
  ]
  return `${AUTH_URL}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`
}

function basicAuth() {
  const { id, secret } = creds()
  return 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64')
}

async function saveTokens(tokens, extra = {}) {
  const sb = admin()
  const row = {
    provider: PROVIDER,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: new Date(Date.now() + (tokens.expires_in || 1800) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
    ...extra,
  }
  await sb.from('app_integrations').upsert(row, { onConflict: 'provider' })
  // One truth for "is Xero connected": mirror onto the division's integrations row,
  // which the Connections tab reads.
  try {
    const { data: d } = await sb.from('divisions').select('id').eq('slug', 'property_care').single()
    const { data: cur } = await sb.from('app_integrations').select('tenant_id, tenant_name').eq('provider', PROVIDER).maybeSingle()
    if (d) await sb.from('division_integrations').upsert({ division_id: d.id, provider: 'xero', access_token: row.access_token, refresh_token: row.refresh_token, expires_at: row.expires_at,
      external_id: cur?.tenant_id || null, external_name: cur?.tenant_name || 'Xero', updated_at: row.updated_at }, { onConflict: 'division_id,provider' })
  } catch { /* status display only */ }
  return row
}

// Step 2 of OAuth: exchange the authorization code for tokens, then resolve the
// tenant (organisation) this connection is for.
export async function exchangeCode(code, connectedBy) {
  const { redirect } = creds()
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: basicAuth(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect }),
  })
  const tokens = await res.json()
  if (!res.ok) throw new Error(`Xero token exchange failed: ${JSON.stringify(tokens).slice(0, 300)}`)

  // Which organisation(s) did they authorise? Take the first.
  const conns = await (await fetch(CONNECTIONS_URL, {
    headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json' },
  })).json()
  const tenant = Array.isArray(conns) ? conns[0] : null

  await saveTokens(tokens, {
    tenant_id: tenant?.tenantId || null,
    tenant_name: tenant?.tenantName || null,
    connected_by: connectedBy || null,
    connected_at: new Date().toISOString(),
  })
  return { tenantName: tenant?.tenantName, tenantId: tenant?.tenantId }
}

async function loadConn() {
  const sb = admin()
  const { data } = await sb.from('app_integrations').select('*').eq('provider', PROVIDER).maybeSingle()
  return data
}

export async function status() {
  const conn = await loadConn()
  return {
    configured: isConfigured(),
    connected: !!conn?.refresh_token,
    tenantName: conn?.tenant_name || null,
    connectedAt: conn?.connected_at || null,
  }
}

// Return a valid access token, refreshing (and persisting the rotated refresh
// token) if the current one is within 60s of expiry.
async function accessToken() {
  const conn = await loadConn()
  if (!conn?.refresh_token) {
    const e = new Error('Xero is not connected yet.'); e.status = 409; throw e
  }
  const expMs = conn.expires_at ? new Date(conn.expires_at).getTime() : 0
  if (expMs - Date.now() > 60_000 && conn.access_token) {
    return { token: conn.access_token, tenantId: conn.tenant_id }
  }
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: basicAuth(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: conn.refresh_token }),
  })
  const tokens = await res.json()
  if (!res.ok) throw new Error(`Xero token refresh failed: ${JSON.stringify(tokens).slice(0, 200)}`)
  const saved = await saveTokens(tokens, { tenant_id: conn.tenant_id, tenant_name: conn.tenant_name })
  return { token: saved.access_token, tenantId: conn.tenant_id }
}

async function xeroApi(path, { method = 'GET', body } = {}) {
  const { token, tenantId } = await accessToken()
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Xero-tenant-id': tenantId,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : {} } catch { data = { raw: text } }
  if (!res.ok) {
    const err = new Error(`Xero ${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

// Build the full Xero contact card from what we know about the customer:
// split name, email, phone, and the property address (shown on the invoice).
function buildContactFields({ name, email, phone, address, postcode, city }) {
  const safeName = (name || 'Customer').trim()
  const [firstName, ...rest] = safeName.split(/\s+/)
  const lastName = rest.join(' ')
  const fields = { Name: safeName }
  if (firstName) fields.FirstName = firstName
  if (lastName) fields.LastName = lastName
  if (email) fields.EmailAddress = email
  if (phone) fields.Phones = [{ PhoneType: 'DEFAULT', PhoneNumber: String(phone) }]
  if (address || postcode) {
    // The app's address field often already ends with the postcode; strip it
    // from the line so it does not show twice when we also set PostalCode.
    let line = (address || '').trim()
    if (postcode && line) {
      const pat = postcode.replace(/\s+/g, '').split('').map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')
      line = (line.replace(new RegExp(`[,\\s]*${pat}\\s*$`, 'i'), '').replace(/[,\s]+$/, '').trim()) || line
    }
    const a = { AddressLine1: line || undefined, City: city || undefined, PostalCode: postcode || undefined }
    // POBOX is the billing address Xero prints on the invoice; STREET is the
    // physical address on the contact card. Set both to the property.
    fields.Addresses = [{ AddressType: 'POBOX', ...a }, { AddressType: 'STREET', ...a }]
  }
  return fields
}

// Does a fetched Xero contact already have a non-empty value for a field group?
const hasPhone = (c) => (c?.Phones || []).some((p) => p?.PhoneNumber)
const hasAddress = (c) => (c?.Addresses || []).some((a) => a?.AddressLine1 || a?.PostalCode)

// Find or create a Xero contact, populating the full card. If the contact
// already exists but is missing phone / address / name parts, enrich those
// (never overwriting details already on file). Returns details of what happened
// so callers (backfill, agent) can report; throws only on a hard API failure.
export async function syncContactCard({ name, email, phone, address, postcode, city, force = false }) {
  const want = buildContactFields({ name, email, phone, address, postcode, city })
  if (email) {
    const found = await xeroApi(`/Contacts?where=${encodeURIComponent(`EmailAddress="${email.replace(/"/g, '')}"`)}`)
    const existing = found?.Contacts?.[0]
    if (existing) {
      const patch = { ContactID: existing.ContactID }
      const added = []
      // Normally only fill empty fields (never overwrite). force=true rewrites
      // our auto-set fields (used by the backfill to apply formatting fixes).
      if ((force || !existing.FirstName) && want.FirstName) { patch.FirstName = want.FirstName; if (want.LastName) patch.LastName = want.LastName; added.push('name') }
      if ((force || !hasPhone(existing)) && want.Phones) { patch.Phones = want.Phones; added.push('phone') }
      if ((force || !hasAddress(existing)) && want.Addresses) { patch.Addresses = want.Addresses; added.push('address') }
      if (added.length) await xeroApi('/Contacts', { method: 'POST', body: { Contacts: [patch] } })
      return { contactId: existing.ContactID, action: added.length ? 'enriched' : 'already complete', added }
    }
  }
  const created = await xeroApi('/Contacts', { method: 'POST', body: { Contacts: [want] } })
  return { contactId: created.Contacts[0].ContactID, action: 'created', added: ['name', 'email', phone ? 'phone' : null, address ? 'address' : null].filter(Boolean) }
}

// Read a contact's card by email (for verification / display). Returns the raw
// Xero contact or null.
export async function getContactByEmail(email) {
  if (!email) return null
  const found = await xeroApi(`/Contacts?where=${encodeURIComponent(`EmailAddress="${String(email).replace(/"/g, '')}"`)}`)
  return found?.Contacts?.[0] || null
}

// Archive a contact (soft-delete; Xero has no hard delete via the API).
export async function archiveContact(contactId) {
  return xeroApi('/Contacts', { method: 'POST', body: { Contacts: [{ ContactID: contactId, ContactStatus: 'ARCHIVED' }] } })
}

// Back-compat wrapper for the invoice path: returns just the contact id, and
// never throws on enrichment (an invoice must raise even if the card update fails).
async function ensureContact(fields) {
  try {
    const r = await syncContactCard(fields)
    return r.contactId
  } catch (e) {
    // Enrichment failed — fall back to a bare create so the invoice still raises.
    if (fields.email) {
      const found = await xeroApi(`/Contacts?where=${encodeURIComponent(`EmailAddress="${fields.email.replace(/"/g, '')}"`)}`)
      if (found?.Contacts?.[0]) return found.Contacts[0].ContactID
    }
    const created = await xeroApi('/Contacts', { method: 'POST', body: { Contacts: [{ Name: (fields.name || 'Customer').trim(), EmailAddress: fields.email || undefined }] } })
    return created.Contacts[0].ContactID
  }
}

// Create an ACCREC (sales) invoice. amountExVat is the net; Xero adds VAT via the
// tax type. lineDescription is the single line. status: 'AUTHORISED' (issued,
// awaiting payment) or 'DRAFT'. Returns { invoiceId, invoiceNumber }.
export async function createSalesInvoice({ customerName, customerEmail, customerPhone, customerAddress, customerPostcode, customerCity, reference, lineDescription, amountExVat, dueInDays = 7 }) {
  const contactId = await ensureContact({ name: customerName, email: customerEmail, phone: customerPhone, address: customerAddress, postcode: customerPostcode, city: customerCity })
  const due = new Date(Date.now() + dueInDays * 86400000).toISOString().slice(0, 10)
  const payload = {
    Invoices: [{
      Type: 'ACCREC',
      Contact: { ContactID: contactId },
      Date: new Date().toISOString().slice(0, 10),
      DueDate: due,
      Reference: reference || undefined,
      Status: 'AUTHORISED',
      LineAmountTypes: 'Exclusive',
      LineItems: [{
        Description: lineDescription,
        Quantity: 1,
        UnitAmount: Number(Number(amountExVat).toFixed(2)),
        AccountCode: SALES_ACCOUNT,
        TaxType: VAT_TAX_TYPE,
      }],
    }],
  }
  const res = await xeroApi('/Invoices', { method: 'POST', body: payload })
  const inv = res.Invoices[0]
  return { invoiceId: inv.InvoiceID, invoiceNumber: inv.InvoiceNumber, total: Number(inv.Total), totalTax: Number(inv.TotalTax) }
}

// Whether auto-mark-paid is set up (a payment/clearing account is configured).
export function canMarkPaid() {
  return !!process.env.XERO_PAYMENT_ACCOUNT
}

// Mark an issued invoice fully paid (records a payment against it). The target
// is XERO_PAYMENT_ACCOUNT — a bank/clearing account money landed in (e.g. a
// Stripe clearing account). Accepts either an account Code or an AccountID
// (UUID). Never falls back to the sales account (a payment cannot post there).
export async function markInvoicePaid({ invoiceId, amount, reference }) {
  const account = process.env.XERO_PAYMENT_ACCOUNT
  if (!account) { const e = new Error('No payment account configured'); e.skip = true; throw e }
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(account)
  await xeroApi('/Payments', {
    method: 'POST',
    body: {
      Payments: [{
        Invoice: { InvoiceID: invoiceId },
        Account: isUuid ? { AccountID: account } : { Code: account },
        Date: new Date().toISOString().slice(0, 10),
        Amount: Number(Number(amount).toFixed(2)),
        Reference: reference || undefined,
      }],
    },
  })
  return { ok: true }
}

// Void an issued, unpaid invoice (POST with Status VOIDED). Used to cancel a
// mistaken invoice and to clean up test invoices.
export async function voidInvoice(invoiceId) {
  return xeroApi('/Invoices', { method: 'POST', body: { Invoices: [{ InvoiceID: invoiceId, Status: 'VOIDED' }] } })
}

// Fetch one invoice (to check status / amount due). Returns the raw invoice or null.
export async function getInvoiceById(invoiceId) {
  if (!invoiceId) return null
  const d = await xeroApi(`/Invoices/${invoiceId}`)
  return d?.Invoices?.[0] || null
}

// Email an approved (AUTHORISED) ACCREC invoice to its contact using Xero's own
// default invoice email template and branding (PDF attached). The invoice must
// be approved and the contact must have an email address. Xero returns 204 No
// Content on success. Sending is driven entirely by Xero, so the customer gets
// the standard-looking invoice email with your payment terms.
export async function emailInvoice(invoiceId) {
  if (!invoiceId) throw new Error('emailInvoice needs an invoiceId')
  return xeroApi(`/Invoices/${invoiceId}/Email`, { method: 'POST' })
}

export const XERO_DEFAULTS = { SALES_ACCOUNT, VAT_TAX_TYPE }
