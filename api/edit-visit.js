import { admin, requireUser, canManage } from './_lib/supabaseAdmin.js'

// Office corrects who was on site for a day that has already been recorded:
// the lead engineer and their hours (rate 1 / rate 2), a second person and
// theirs, and how that second person is paid - a share of the day like an
// engineer, or a flat day rate like a labourer (the rest of the labour charge
// stays with HUBB). Rewrites the day's time entries and pay items; the
// customer's invoice is left alone. Refused once any pay for the day has been
// approved or paid.
//   POST /api/edit-visit  { visit_id, profile_id, hours, ooh_hours,
//                           helper_id, helper_hours, helper_ooh_hours, helper_pay_type, helper_day_rate,
//                           helper_gas_pct (the second person's share of the gas pay, 0-100),
//                           materials_paid_by ({ material_id: profile_id } - who gets each one back) }
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const b = req.body || {}
  const { visit_id, profile_id } = b
  if (!visit_id || !profile_id) return res.status(400).json({ error: 'visit_id and profile_id are required' })
  const n = (x) => Math.max(0, Number(x) || 0)
  const hours = n(b.hours), ooh = n(b.ooh_hours)
  const helper_id = b.helper_id || null
  const hh = helper_id ? n(b.helper_hours) : 0, hooh = helper_id ? n(b.helper_ooh_hours) : 0
  const helper_pay_type = helper_id ? (b.helper_pay_type === 'day_rate' ? 'day_rate' : 'share') : null
  const helper_day_rate = helper_pay_type === 'day_rate' ? n(b.helper_day_rate) : null
  const helper_gas_pct = helper_id ? Math.min(100, n(b.helper_gas_pct)) : 0
  const paidBy = b.materials_paid_by && typeof b.materials_paid_by === 'object' ? b.materials_paid_by : {}
  if (!(hours + ooh > 0)) return res.status(400).json({ error: "Put in the lead engineer's hours" })
  if (helper_id && helper_id === profile_id) return res.status(400).json({ error: 'The second person needs to be someone else' })
  if (helper_id && !(hh + hooh > 0)) return res.status(400).json({ error: "Put in the second person's hours" })
  if (helper_pay_type === 'day_rate' && !(helper_day_rate > 0)) return res.status(400).json({ error: 'Put in the day rate' })

  const sb = admin()
  const { data: v } = await sb.from('visits').select('*').eq('id', visit_id).maybeSingle()
  if (!v) return res.status(404).json({ error: 'Day not found' })
  if (!canManage(caller, v.division_id)) return res.status(403).json({ error: 'Only the group owner or a division admin can change a day' })
  const [{ data: pays }, { data: division }, { data: inv }, { data: rates }, { data: people }, { data: mats }] = await Promise.all([
    sb.from('pay_items').select('*').eq('visit_id', visit_id),
    sb.from('divisions').select('pay_labour_share_pct, pay_gas_share_pct, pay_materials_reimburse_pct, pay_materials_cap').eq('id', v.division_id).single(),
    v.invoice_id ? sb.from('invoices').select('lines, status, paid_at').eq('id', v.invoice_id).maybeSingle() : Promise.resolve({ data: null }),
    sb.from('rate_cards').select('description, unit_price').eq('division_id', v.division_id),
    sb.from('profiles').select('id, full_name').in('id', [profile_id, helper_id].filter(Boolean)),
    sb.from('materials').select('id, qty, unit_cost, paid_by').eq('visit_id', visit_id),
  ])
  if ((pays || []).some((p) => ['approved', 'paid'].includes(p.status))) return res.status(400).json({ error: "Pay for this day has already been approved or paid, so it can't be changed here" })
  const name = (id) => people?.find((p) => p.id === id)?.full_name || 'engineer'

  // the day's rates: what the invoice charged, else the rate card
  const lines = inv?.lines || []
  const hourLine = (re) => lines.find((l) => re.test(l.description || ''))
  const cardRate = (m) => Number(rates?.find((r) => r.description.includes(m))?.unit_price) || 0
  const rate = Number(hourLine(/rate 1|standard|labour(?!.*out)/i)?.unit_price) || cardRate('hourly') || 130
  const oohRate = Number(hourLine(/rate 2|out[- ]of[- ]hours/i)?.unit_price) || cardRate('Out-of-hours') || rate
  const LAB = (division?.pay_labour_share_pct ?? 45) / 100, GAS = (division?.pay_gas_share_pct ?? 50) / 100
  const REIMB = (division?.pay_materials_reimburse_pct ?? 100) / 100, CAP = division?.pay_materials_cap == null ? null : Number(division.pay_materials_cap)
  const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100
  const gasTotal = (Number(v.tracer_bottles) || (v.tracer_gas ? 1 : 0)) * (v.tracer_price != null ? Number(v.tracer_price) : cardRate('Tracer') || 250)
  // who paid for each material: the form's answer, else what is recorded, else the (new) lead
  const matRows = (mats || []).map((m) => ({ ...m, paid_by: [profile_id, helper_id].includes(paidBy[m.id]) ? paidBy[m.id] : (m.paid_by && [profile_id, helper_id].includes(m.paid_by) ? m.paid_by : profile_id) }))
  const costOf = (who) => matRows.filter((m) => m.paid_by === who).reduce((t, m) => t + (Number(m.qty) || 0) * (Number(m.unit_cost) || 0), 0)
  const matsPay = (who) => { const cost = r2(costOf(who)); const full = r2(cost * REIMB); const capped = CAP != null && full > CAP; return { materials: capped ? CAP : full, materials_cost: cost, capped } }
  const old = (pays || []).find((p) => p.profile_id === v.profile_id) || pays?.[0]
  const status = old?.status || (inv?.status === 'paid' ? 'due' : 'held')
  const earned = old?.earned || (inv?.status === 'paid' ? (inv.paid_at || '').slice(0, 10) || null : null)

  try {
    // someone from another team joins this division as field staff, so they can see the job
    const { data: dv } = await sb.from('divisions').select('field_role').eq('id', v.division_id).single()
    for (const pid of [profile_id, helper_id].filter(Boolean)) {
      const { data: m } = await sb.from('division_members').select('profile_id').eq('division_id', v.division_id).eq('profile_id', pid).maybeSingle()
      if (!m) await sb.from('division_members').insert({ division_id: v.division_id, profile_id: pid, role: dv?.field_role || 'engineer' })
    }
    const { error: ve } = await sb.from('visits').update({ profile_id, hours, ooh_hours: ooh, out_of_hours: ooh > 0, helper_id, helper_hours: hh, helper_ooh_hours: hooh, helper_pay_type, helper_day_rate, helper_gas_pct }).eq('id', visit_id)
    if (ve) throw ve
    for (const m of matRows) if (m.paid_by !== (mats || []).find((x) => x.id === m.id)?.paid_by) await sb.from('materials').update({ paid_by: m.paid_by }).eq('id', m.id)
    await sb.from('time_entries').delete().eq('visit_id', visit_id)
    await sb.from('pay_items').delete().eq('visit_id', visit_id)
    const base = { job_id: v.job_id, division_id: v.division_id, visit_id, date: v.date }
    const leadLabour = r2((hours * rate + ooh * oohRate) * LAB), gasPay = r2(gasTotal * GAS)
    const leadGas = r2(gasPay * (1 - helper_gas_pct / 100)), helperGas = r2(gasPay - leadGas)
    const leadMats = matsPay(profile_id)
    const rows = [{ ...base, profile_id, hours: hours + ooh, labour: leadLabour, gas: leadGas, ...leadMats, total: r2(leadLabour + leadGas + leadMats.materials), status, earned, kind: 'share' }]
    const times = [{ ...base, profile_id, start_time: v.arrived_at, end_time: v.left_at, hours: hours + ooh, out_of_hours: ooh > 0, source: 'report', note: 'Corrected by the office' }]
    if (helper_id) {
      const hl = helper_pay_type === 'day_rate' ? r2(helper_day_rate) : r2((hh * rate + hooh * oohRate) * LAB)
      const hm = matsPay(helper_id)
      rows.push({ ...base, profile_id: helper_id, hours: hh + hooh, labour: hl, gas: helperGas, ...hm, total: r2(hl + helperGas + hm.materials), status, earned, kind: helper_pay_type })
      times.push({ ...base, profile_id: helper_id, hours: hh + hooh, out_of_hours: hooh > 0, source: 'report', note: `${helper_pay_type === 'day_rate' ? 'Labourer (day rate)' : 'Second engineer'} - corrected by the office` })
    }
    const { error: pe } = await sb.from('pay_items').insert(rows); if (pe) throw pe
    const { error: te } = await sb.from('time_entries').insert(times); if (te) throw te
    const fmtH = (a, b) => `${a} hr${b ? ` + ${b} hr OOH` : ''}`
    await sb.from('activity').insert({ job_id: v.job_id, division_id: v.division_id, actor_id: caller.user.id,
      what: `Day ${v.day_no} corrected: ${name(profile_id)} ${fmtH(hours, ooh)}${helper_id ? ` + ${name(helper_id)} ${fmtH(hh, hooh)}${helper_pay_type === 'day_rate' ? ` (day rate £${helper_day_rate})` : ''}${helper_gas_pct ? `, ${helper_gas_pct}% of the gas` : ''}${costOf(helper_id) ? `, £${r2(costOf(helper_id))} materials theirs` : ''}` : ''} - pay re-split` })
    return res.status(200).json({ ok: true })
  } catch (e) {
    console.error('edit-visit', e)
    return res.status(500).json({ error: e.message })
  }
}
