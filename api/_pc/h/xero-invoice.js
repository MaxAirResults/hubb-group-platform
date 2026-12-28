import Stripe from 'stripe'
import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { isConfigured as xeroConfigured, createSalesInvoice } from '../lib/xero.js'

export const maxDuration = 30

// WORKS INVOICING (Xero Phase 2) — office only.
// Raises the deposit (default 20% of the works value ex VAT) or the balance
// (the remainder) as a Xero invoice, and creates a matching Stripe payment link
// for the office to send. When that link is paid, api/stripe-webhook marks the
// invoice paid. Human-triggered (a button on the job) so the amount can be
// checked first. Never double-raises.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try { await requireStaff(req.headers.authorization) }
  catch (e) { return res.status(e.status || 401).json({ error: e.message }) }

  const { jobId, kind } = req.body || {}
  if (!jobId || !['deposit', 'balance'].includes(kind)) {
    return res.status(400).json({ error: 'jobId and kind (deposit|balance) are required' })
  }
  if (!xeroConfigured()) return res.status(503).json({ error: 'Xero is not connected.' })
  if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Stripe is not configured.' })

  const sb = admin()
  try {
    const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).maybeSingle()
    if (!job) return res.status(404).json({ error: 'Job not found' })

    if (kind === 'deposit' && job.xero_deposit_invoice_id) {
      return res.status(409).json({ error: `Deposit invoice already raised (${job.xero_deposit_invoice_number || 'exists'}).` })
    }
    if (kind === 'balance' && job.xero_balance_invoice_id) {
      return res.status(409).json({ error: `Balance invoice already raised (${job.xero_balance_invoice_number || 'exists'}).` })
    }

    // Works value (ex VAT) = the accepted quote's subtotal (nets any survey
    // credit / IBG). Prefer the accepted quote, else the highest-value one.
    const { data: quotes } = await sb.from('quotes')
      .select('quote_number, subtotal, total_inc_vat, customer_response')
      .eq('job_id', jobId)
    const rank = (q) => (q.customer_response === 'accepted' ? 2 : 1)
    const quote = (quotes || []).sort((a, b) => rank(b) - rank(a) || (Number(b.total_inc_vat) || 0) - (Number(a.total_inc_vat) || 0))[0]
    const base = Number(quote?.subtotal)
    if (!quote || !base) return res.status(409).json({ error: 'No accepted quote with a value to invoice on this job.' })

    const pct = job.deposit_pct != null ? Number(job.deposit_pct) : 0.20
    const depositExVat = Math.round(base * pct * 100) / 100
    const amountExVat = kind === 'deposit' ? depositExVat : Math.round((base - depositExVat) * 100) / 100
    const pctLabel = Math.round(pct * 100)
    const addr = job.property_address || 'the property'
    const qref = quote.quote_number ? ` (quote ${quote.quote_number})` : ''
    const lineDescription = kind === 'deposit'
      ? `Deposit (${pctLabel}%) for works at ${addr}${qref}`
      : `Balance for works at ${addr}${qref}`

    // 1) Raise the Xero invoice (unpaid).
    const inv = await createSalesInvoice({
      customerName: job.customer_name,
      customerEmail: job.customer_email,
      customerPhone: job.customer_phone,
      customerAddress: job.property_address,
      customerPostcode: job.property_postcode,
      reference: job.job_number || '',
      lineDescription,
      amountExVat,
      dueInDays: kind === 'deposit' ? 7 : 14,
    })

    // 2) Stripe payment link for the inc-VAT total (matches the Xero invoice).
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    const price = await stripe.prices.create({
      currency: 'gbp',
      unit_amount: Math.round(inv.total * 100),
      product_data: { name: lineDescription },
    })
    const pl = await stripe.paymentLinks.create({
      line_items: [{ price: price.id, quantity: 1 }],
      metadata: { jobId, kind, job_number: job.job_number || '' },
      payment_intent_data: { metadata: { jobId, kind, job_number: job.job_number || '' } },
    })

    // 3) Remember invoice + link on the job.
    const patch = kind === 'deposit'
      ? { xero_deposit_invoice_id: inv.invoiceId, xero_deposit_invoice_number: inv.invoiceNumber, deposit_stripe_link: pl.url, deposit_plink_id: pl.id }
      : { xero_balance_invoice_id: inv.invoiceId, xero_balance_invoice_number: inv.invoiceNumber, balance_stripe_link: pl.url, balance_plink_id: pl.id }
    await sb.from('survey_jobs').update(patch).eq('id', jobId)
    await sb.from('audit_log').insert({
      job_id: jobId, user_id: null, action: `xero_${kind}_invoice_raised`,
      detail: `${kind === 'deposit' ? `Deposit (${pctLabel}%)` : 'Balance'} invoice ${inv.invoiceNumber} raised — £${inv.total.toFixed(2)} inc VAT`,
    })

    return res.status(200).json({ ok: true, invoiceNumber: inv.invoiceNumber, total: inv.total, link: pl.url })
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Could not raise the invoice.' })
  }
}
