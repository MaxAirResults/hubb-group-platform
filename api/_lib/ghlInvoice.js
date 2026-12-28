import { saveIntegration } from './integrations.js'

// Builds the GHL invoice for one of ours. The business block, bank details
// footer, VAT tax and sender are copied from the division's last GHL invoice
// the first time and cached in the integration config (config.invoice_defaults),
// so the app's invoices look exactly like the ones the office already sends.
export async function invoiceDefaults(ghl, division_id) {
  const have = ghl.config.invoice_defaults
  if (have?.businessDetails) return have
  const last = (await ghl.invoices(1))?.invoices?.[0]
  if (!last) throw new Error('No invoice in GHL yet to copy the business details from')
  const tax = (last.invoiceItems || []).flatMap((i) => i.taxes || []).find((t) => t?._id) || null
  const defaults = {
    businessDetails: last.businessDetails, termsNotes: last.termsNotes || '', title: last.title || 'INVOICE',
    tax: tax ? { _id: tax._id, name: tax.name, rate: tax.rate, calculation: tax.calculation || 'exclusive' } : null,
    user_id: last.sentBy || null, from: last.sentFrom || null,
  }
  await saveIntegration(division_id, 'ghl', { config: { ...ghl.config, invoice_defaults: defaults } })
  return defaults
}

export const londonToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())

export function buildInvoiceBody({ defaults, division, job, invoice, contact }) {
  const vat = Number(division.vat_rate || 0)
  const taxes = vat > 0 && defaults.tax ? [{ ...defaults.tax, rate: vat }] : []
  const items = (invoice.lines || []).filter((l) => Number(l.qty) > 0).map((l) => ({
    name: String(l.description || 'Work carried out').slice(0, 200), currency: 'GBP', amount: Number(l.unit_price || 0), qty: Number(l.qty || 1), taxes,
  }))
  if (vat > 0 && !defaults.tax) items.push({ name: `VAT at ${vat}%`, currency: 'GBP', amount: Number(invoice.vat || 0), qty: 1, taxes: [] })
  const today = londonToday()
  const email = contact?.email || job.customer_email || ''
  const phone = contact?.phone || job.customer_phone || ''
  return {
    name: `${job.job_number} ${invoice.number}`.trim(), title: defaults.title || 'INVOICE', currency: 'GBP', liveMode: true,
    businessDetails: defaults.businessDetails, termsNotes: defaults.termsNotes || '',
    contactDetails: { id: job.ghl_contact_id, name: contact?.contactName || `${contact?.firstName || ''} ${contact?.lastName || ''}`.trim() || job.customer_name || '', email, phoneNo: phone,
      address: { addressLine1: job.address || '', postalCode: job.postcode || '', countryCode: 'GB' } },
    items, discount: { value: 0, type: 'percentage' },
    issueDate: today, dueDate: today,   // the office's terms: due within 24 hours
    sentTo: { email: email ? [email] : [], phoneNo: phone ? [phone] : [] },
  }
}

// email + text when we have both; GHL needs at least one or it is "send manually".
export function sendAction(body) {
  const e = body.sentTo.email.length, p = body.sentTo.phoneNo.length
  return e && p ? 'sms_and_email' : e ? 'email' : p ? 'sms' : 'send_manually'
}
