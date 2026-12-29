import Stripe from 'stripe'
import { admin } from './supabaseAdmin.js'
import { isConfigured as xeroConfigured, createSalesInvoice, markInvoicePaid, canMarkPaid } from './xero.js'

// Raise a works invoice (deposit or balance) in Xero + a Stripe payment link, and
// remember them on the job. Shared by the /api/xero-invoice endpoint and the
// WhatsApp command channel. Returns { invoiceNumber, total, link }. Throws with a
// clear message the caller can relay.
export async function raiseWorksInvoice({ jobId, kind }) {
  if (!['deposit', 'balance'].includes(kind)) throw new Error('kind must be deposit or balance')
  if (!xeroConfigured()) throw new Error('Xero is not connected')
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('Stripe is not configured')

  const sb = admin()
  const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).maybeSingle()
  if (!job) throw new Error('Job not found')
  if (kind === 'deposit' && job.xero_deposit_invoice_id) throw new Error(`Deposit invoice already raised (${job.xero_deposit_invoice_number || 'exists'})`)
  if (kind === 'balance' && job.xero_balance_invoice_id) throw new Error(`Balance invoice already raised (${job.xero_balance_invoice_number || 'exists'})`)

  const { data: quotes } = await sb.from('quotes').select('id, quote_number, subtotal, total_inc_vat, customer_response, deposit_pct').eq('job_id', jobId)
  const rank = (q) => (q.customer_response === 'accepted' ? 2 : 1)
  const quote = (quotes || []).sort((a, b) => rank(b) - rank(a) || (Number(b.total_inc_vat) || 0) - (Number(a.total_inc_vat) || 0))[0]
  if (!quote || !Number(quote.subtotal)) throw new Error('No accepted quote with a value to invoice')
  // The order form (if one was completed) carries a discount and any deposit taken on the doorstep.
  const { data: order } = await sb.from('quote_orders').select('*').eq('quote_id', quote.id).maybeSingle()
  const discount = Number(order?.discount) || 0
  const base = Math.round((Number(quote.subtotal) - discount) * 100) / 100
  if (base <= 0) throw new Error('Nothing left to invoice after the discount')

  const pctRaw = job.deposit_pct != null ? Number(job.deposit_pct) : quote.deposit_pct != null ? Number(quote.deposit_pct) : 20
  const pct = pctRaw > 1 ? pctRaw / 100 : pctRaw
  const depositPaidOnSite = Number(order?.deposit_paid) || 0           // inc VAT, taken by card machine / cash / cheque / transfer
  const depositExVat = depositPaidOnSite ? Math.round((depositPaidOnSite / 1.2) * 100) / 100 : Math.round(base * pct * 100) / 100
  const amountExVat = kind === 'deposit' ? depositExVat : Math.round((base - depositExVat) * 100) / 100
  if (amountExVat <= 0) throw new Error(`Nothing to invoice for the ${kind}`)
  const addr = job.property_address || 'the property'
  const qref = quote.quote_number ? ` (quote ${quote.quote_number})` : ''
  const disc = discount ? ` less £${discount.toFixed(2)} discount${order?.discount_reason ? ` (${order.discount_reason})` : ''}` : ''
  const lineDescription = kind === 'deposit' ? `Deposit (${depositPaidOnSite ? 'paid on site' : `${Math.round(pct * 100)}%`}) for works at ${addr}${qref}` : `Balance for works at ${addr}${qref}${disc}`

  const inv = await createSalesInvoice({ customerName: job.customer_name, customerEmail: job.customer_email, customerPhone: job.customer_phone, customerAddress: job.property_address, customerPostcode: job.property_postcode, reference: job.job_number || '', lineDescription, amountExVat, dueInDays: kind === 'deposit' ? 7 : 14 })

  // A deposit already taken on the doorstep: invoice it and mark it paid in Xero, no payment link.
  if (kind === 'deposit' && depositPaidOnSite) {
    let paidNote = ''
    if (canMarkPaid()) { try { await markInvoicePaid({ invoiceId: inv.invoiceId, amount: inv.total, reference: `${order.deposit_method || 'on site'} ${order.order_number || ''}`.trim() }); paidNote = ', marked paid' } catch (e) { paidNote = `, could not mark paid in Xero: ${String(e.message).slice(0, 120)}` } }
    await sb.from('survey_jobs').update({ xero_deposit_invoice_id: inv.invoiceId, xero_deposit_invoice_number: inv.invoiceNumber, deposit_paid_at: job.deposit_paid_at || order.signed_at || new Date().toISOString() }).eq('id', jobId)
    await sb.from('audit_log').insert({ job_id: jobId, user_id: null, action: 'xero_deposit_invoice_raised', detail: `Deposit invoice ${inv.invoiceNumber} raised for £${inv.total.toFixed(2)} taken on site by ${order.deposit_method || 'unknown method'}${paidNote}` })
    return { invoiceNumber: inv.invoiceNumber, total: inv.total, link: null, paidOnSite: true }
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
  const price = await stripe.prices.create({ currency: 'gbp', unit_amount: Math.round(inv.total * 100), product_data: { name: lineDescription } })
  const pl = await stripe.paymentLinks.create({ line_items: [{ price: price.id, quantity: 1 }], metadata: { jobId, kind, job_number: job.job_number || '' }, payment_intent_data: { metadata: { jobId, kind, job_number: job.job_number || '' } } })

  const patch = kind === 'deposit'
    ? { xero_deposit_invoice_id: inv.invoiceId, xero_deposit_invoice_number: inv.invoiceNumber, deposit_stripe_link: pl.url, deposit_plink_id: pl.id }
    : { xero_balance_invoice_id: inv.invoiceId, xero_balance_invoice_number: inv.invoiceNumber, balance_stripe_link: pl.url, balance_plink_id: pl.id }
  await sb.from('survey_jobs').update(patch).eq('id', jobId)
  await sb.from('audit_log').insert({ job_id: jobId, user_id: null, action: `xero_${kind}_invoice_raised`, detail: `${kind} invoice ${inv.invoiceNumber} raised — £${inv.total.toFixed(2)} inc VAT${disc}` })

  return { invoiceNumber: inv.invoiceNumber, total: inv.total, link: pl.url }
}

// Raise a FREE-FORM invoice for any amount and description against a customer's
// job — the general "send any invoice" path (not tied to a quote). Creates the
// Xero invoice (full contact card) + a Stripe payment link, logs it, and returns
// { invoiceNumber, total, link, invoiceId }. amountExVat is the net; VAT is added
// by Xero. The Stripe link carries the Xero invoice id so the webhook can
// auto-mark it paid. Throws with a clear message the caller can relay.
export async function raiseCustomInvoice({ jobId, description, amountExVat, dueInDays = 7 }) {
  if (!xeroConfigured()) throw new Error('Xero is not connected')
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('Stripe is not configured')
  const amt = Number(amountExVat)
  if (!amt || amt <= 0) throw new Error('A positive amount is required')
  if (!description || !String(description).trim()) throw new Error('A description of what the invoice is for is required')

  const sb = admin()
  const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).maybeSingle()
  if (!job) throw new Error('Job not found')

  const inv = await createSalesInvoice({
    customerName: job.customer_name, customerEmail: job.customer_email, customerPhone: job.customer_phone,
    customerAddress: job.property_address, customerPostcode: job.property_postcode,
    reference: job.job_number || '', lineDescription: String(description).trim(), amountExVat: Math.round(amt * 100) / 100, dueInDays,
  })

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
  const price = await stripe.prices.create({ currency: 'gbp', unit_amount: Math.round(inv.total * 100), product_data: { name: String(description).trim() } })
  const meta = { jobId, kind: 'custom', xeroInvoiceId: inv.invoiceId, xeroInvoiceNumber: inv.invoiceNumber, job_number: job.job_number || '' }
  const pl = await stripe.paymentLinks.create({ line_items: [{ price: price.id, quantity: 1 }], metadata: meta, payment_intent_data: { metadata: meta } })

  await sb.from('audit_log').insert({ job_id: jobId, user_id: null, action: 'xero_custom_invoice_raised', detail: `Custom invoice ${inv.invoiceNumber} raised — ${String(description).trim().slice(0, 80)} — £${inv.total.toFixed(2)} inc VAT` })

  return { invoiceNumber: inv.invoiceNumber, total: inv.total, link: pl.url, invoiceId: inv.invoiceId }
}
