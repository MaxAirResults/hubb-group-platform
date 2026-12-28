import { admin, requireUser, canManage } from './_lib/supabaseAdmin.js'

// Office adds (or removes) pay for a day that was not a job: training, a yard
// day, travel. A pay item with no job, due straight away (nothing to wait for
// a customer on), dated the day it happened so it lands in that month's run.
//   POST   /api/pay-day { division_id, profile_id, date, note, amount, hours }
//   PATCH  /api/pay-day { id, note, hours, amount }
//   DELETE /api/pay-day { id }
export default async function handler(req, res) {
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const sb = admin()
  if (req.method === 'DELETE') {
    const { id } = req.body || {}
    const { data: p } = await sb.from('pay_items').select('id, division_id, status, job_id').eq('id', id).maybeSingle()
    if (!p) return res.status(404).json({ error: 'Not found' })
    if (p.job_id) return res.status(400).json({ error: 'That pay comes from a job - change the day on the job instead' })
    if (!canManage(caller, p.division_id)) return res.status(403).json({ error: 'Division admin only' })
    if (['approved', 'paid'].includes(p.status)) return res.status(400).json({ error: 'Already approved or paid' })
    const { error } = await sb.from('pay_items').delete().eq('id', id); if (error) return res.status(500).json({ error: error.message })
    return res.status(200).json({ ok: true })
  }
  if (req.method === 'PATCH') {
    // the office corrects a non-job day: what it was, the hours, the amount
    const { id, note, hours, amount } = req.body || {}
    const { data: p } = await sb.from('pay_items').select('id, division_id, status, job_id').eq('id', id).maybeSingle()
    if (!p) return res.status(404).json({ error: 'Not found' })
    if (p.job_id) return res.status(400).json({ error: 'That pay comes from a job - change the day on the job instead' })
    if (!canManage(caller, p.division_id)) return res.status(403).json({ error: 'Division admin only' })
    if (['approved', 'paid'].includes(p.status)) return res.status(400).json({ error: 'Already approved or paid' })
    const patch = { note: String(note || 'Day').trim().slice(0, 120), hours: Math.max(0, Number(hours) || 0) }
    if (amount != null && amount !== '') { patch.labour = Math.max(0, Number(amount) || 0); patch.total = patch.labour }
    const { error } = await sb.from('pay_items').update(patch).eq('id', id); if (error) return res.status(500).json({ error: error.message })
    return res.status(200).json({ ok: true })
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const { division_id, profile_id, date, note, amount, hours } = req.body || {}
  if (!division_id || !profile_id || !date || !(Number(amount) > 0)) return res.status(400).json({ error: 'division_id, profile_id, date and an amount are required' })
  if (!canManage(caller, division_id)) return res.status(403).json({ error: 'Division admin only' })
  const row = { job_id: null, visit_id: null, division_id, profile_id, date, earned: date, hours: Number(hours) || 0, labour: Number(amount), gas: 0, materials: 0, materials_cost: 0, capped: false,
    total: Number(amount), status: 'due', kind: 'extra', note: String(note || 'Day').trim().slice(0, 120) }
  const { data, error } = await sb.from('pay_items').insert(row).select('id').single()
  if (error) return res.status(500).json({ error: error.message.includes('note') || error.message.includes('null value') ? `${error.message} - has migration 020 been run?` : error.message })
  return res.status(200).json({ ok: true, id: data.id })
}
