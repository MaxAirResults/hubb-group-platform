import { admin, requireUser } from '../lib/supabaseAdmin.js'
import { pushStaff } from '../lib/push.js'

// Discounts on a v2 quote.
//   headroom { quoteId }                      how far this quote can drop without asking (ex VAT)
//   apply    { quoteId, amount, reason }      ex VAT. Within headroom → 'ok'. Below → 'pending' and Lewis is asked.
//   decide   { quoteId, decision, note }      approve | decline (office)
//   clear    { quoteId }                      remove the discount
// The lowest price for a line follows the sheet: lowest covers the covered quantity, lowest-extra per unit over.
// Items with no lowest figure, or marked No discount, hold their list price.
async function floorFor(sb, quoteId) {
  const { data: lines } = await sb.from('quote_lines').select('*').eq('quote_id', quoteId)
  const ids = [...new Set((lines || []).map((l) => l.price_item_id).filter(Boolean))]
  const [{ data: floors }, { data: items }] = await Promise.all([
    ids.length ? sb.from('price_item_costs').select('item_id, floor_price, floor_extra').in('item_id', ids) : { data: [] },
    ids.length ? sb.from('pricing_templates').select('id, notes').in('id', ids) : { data: [] },
  ])
  const fl = Object.fromEntries((floors || []).map((f) => [f.item_id, f])), it = Object.fromEntries((items || []).map((i) => [i.id, i]))
  let gross = 0, floor = 0
  for (const l of lines || []) {
    const lt = Number(l.line_total) || 0; gross += lt
    const f = fl[l.price_item_id]; const noDisc = it[l.price_item_id]?.notes === 'No discount'
    if (!f || noDisc || f.floor_price == null) { floor += lt; continue }
    const qty = Number(l.quantity) || 1
    if (l.covers_qty != null) floor += Number(f.floor_price) + Math.max(0, qty - Number(l.covers_qty)) * Number(f.floor_extra ?? l.extra_price ?? 0)
    else floor += Math.max(qty * Number(f.floor_price), Number(l.min_charge) || 0)
  }
  const r2 = (n) => Math.round(n * 100) / 100
  return { gross: r2(gross), floor: r2(floor), headroom: r2(Math.max(0, gross - floor)) }
}

async function approvers(sb) {
  const { data } = await sb.from('pc_profiles').select('id, full_name, email').in('role', ['admin', 'owner', 'manager'])
  const lewis = (data || []).filter((p) => /lewis/i.test(p.email || '') || /^lewis\b/i.test(p.full_name || ''))
  return lewis.length ? lewis : data || []
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const { user, profile } = await requireUser(req.headers.authorization)
    const { action, quoteId } = req.body || {}
    if (!quoteId || !action) return res.status(400).json({ error: 'quoteId and action are required' })
    const sb = admin()
    const { data: quote } = await sb.from('quotes').select('*').eq('id', quoteId).single()
    if (!quote) return res.status(404).json({ error: 'Quote not found' })
    const { data: job } = await sb.from('survey_jobs').select('id, job_number, customer_name, assigned_surveyor_id').eq('id', quote.job_id).single()
    const staff = ['admin', 'owner', 'manager'].includes(profile?.role)
    if (!staff && job?.assigned_surveyor_id !== user.id && quote.created_by !== user.id) return res.status(403).json({ error: 'Not your quote' })
    if (quote.engine !== 'v2') return res.status(400).json({ error: 'Only phone quotes carry a discount' })
    const now = new Date().toISOString(), who = profile?.full_name || 'someone'
    const audit = (detail) => sb.from('audit_log').insert({ job_id: quote.job_id, user_id: user.id, action: 'discount', detail: detail.slice(0, 200) })

    if (action === 'headroom') return res.status(200).json(await floorFor(sb, quoteId))

    if (action === 'apply') {
      if (quote.sent_to_customer_at && !staff) return res.status(400).json({ error: 'This quote has already gone to the customer' })
      const amount = Math.round((Number(req.body.amount) || 0) * 100) / 100
      if (amount < 0) return res.status(400).json({ error: 'Discount cannot be negative' })
      const f = await floorFor(sb, quoteId)
      if (amount > f.gross) return res.status(400).json({ error: 'Discount is more than the quote' })
      const within = amount <= f.headroom + 0.005
      const status = amount === 0 ? null : within || staff ? 'ok' : 'pending'
      const patch = { discount_ex_vat: amount, discount_reason: req.body.reason || null, discount_status: status, discount_note: null }
      if (status === 'pending') { patch.discount_requested_by = user.id; patch.discount_requested_at = now; patch.discount_decided_by = null; patch.discount_decided_at = null }
      const { error } = await sb.from('quotes').update(patch).eq('id', quoteId)
      if (error) return res.status(400).json({ error: error.message })
      await sb.rpc('quote_recalc', { p_quote: quoteId })
      await audit(amount === 0 ? `Discount removed by ${who}` : `Discount £${amount.toFixed(2)} ex VAT ${status === 'pending' ? 'requested (below lowest, asking Lewis)' : 'applied'} by ${who}${req.body.reason ? `: ${req.body.reason}` : ''}`)
      if (status === 'pending') {
        const to = await approvers(sb)
        const under = Math.round((amount - f.headroom) * 100) / 100
        const msg = `${who} is asking for £${amount.toFixed(2)} off ${quote.quote_number} for ${job?.customer_name || ''} - £${under.toFixed(2)} under the lowest price${req.body.reason ? ` (${req.body.reason})` : ''}`
        if (to.length) await sb.from('notifications').insert(to.map((p) => ({ user_id: p.id, job_id: quote.job_id, type: 'discount', message: `💷 ${msg}` })))
        await pushStaff({ title: 'Discount to approve', body: msg.slice(0, 140), url: '/office/surveys/close' })
      }
      return res.status(200).json({ ok: true, status, ...f })
    }

    if (action === 'decide') {
      if (!staff) return res.status(403).json({ error: 'Only the office can decide a discount' })
      const ok = req.body.decision === 'approve'
      const patch = { discount_status: ok ? 'approved' : 'declined', discount_decided_by: user.id, discount_decided_at: now, discount_note: req.body.note || null }
      await sb.from('quotes').update(patch).eq('id', quoteId)
      await audit(`Discount £${Number(quote.discount_ex_vat).toFixed(2)} ${ok ? 'approved' : 'declined'} by ${who}${req.body.note ? `: ${req.body.note}` : ''}`)
      if (quote.discount_requested_by) await sb.from('notifications').insert({ user_id: quote.discount_requested_by, job_id: quote.job_id, type: 'discount', message: `${ok ? '✅' : '❌'} ${who} ${ok ? 'approved' : 'declined'} the £${Number(quote.discount_ex_vat).toFixed(2)} discount on ${quote.quote_number}${req.body.note ? `: ${req.body.note}` : ''}` })
      return res.status(200).json({ ok: true, status: patch.discount_status })
    }

    if (action === 'clear') {
      await sb.from('quotes').update({ discount_ex_vat: 0, discount_reason: null, discount_status: null, discount_note: null }).eq('id', quoteId)
      await sb.rpc('quote_recalc', { p_quote: quoteId })
      await audit(`Discount removed by ${who}`)
      return res.status(200).json({ ok: true })
    }
    return res.status(400).json({ error: `Unknown action ${action}` })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
