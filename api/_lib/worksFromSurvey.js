import { logActivity } from './jobs.js'

// One database now: an accepted survey quote becomes a works job on the
// Property Care board (what pc-sync did across two databases). Idempotent:
// a survey job maps to one works job, keyed by jobs.pc_job_id.
export async function worksFromSurvey(sb, surveyJobId, quoteId) {
  const { data: division } = await sb.from('divisions').select('id').eq('slug', 'property_care').single()
  const { data: pj } = await sb.from('survey_jobs').select('*').eq('id', surveyJobId).single()
  const { data: q } = await sb.from('quotes').select('*').eq('id', quoteId).single()
  const { data: lines } = await sb.from('quote_lines').select('*').eq('quote_id', quoteId).order('sort_order')
  const { data: sd } = await sb.from('survey_data').select('materials, primary_cause, summary_findings').eq('job_id', surveyJobId).maybeSingle()
  const { data: order } = await sb.from('quote_orders').select('*').eq('quote_id', quoteId).maybeSingle()
  if (!division || !pj || !q) throw new Error('Survey job or quote not found')

  const scope = (lines || []).filter((l) => !l.is_ibg && !l.is_survey_credit).map((l) => ({
    description: l.description,
    spec: [l.specification, l.location ? `Location: ${l.location}` : null, l.note].filter(Boolean).join(' - '),
    qty: Number(l.quantity) || 1, unit: l.unit || 'each', unit_price: Number(l.unit_price) || 0,
    group: l.group_key || 'cause',
  }))
  const value = Math.round((lines || []).filter((l) => !l.is_ibg && !l.is_survey_credit)
    .reduce((t, l) => t + (Number(l.line_total ?? (Number(l.quantity) || 1) * (Number(l.unit_price) || 0)) || 0), 0) * 100) / 100 - (Number(order?.discount) || 0) - (Number(q?.discount_ex_vat) || 0)

  // One works job per accepted quote: reuse the open one for this survey, but a quote accepted after
  // the earlier works were finished (phase two, extra rooms) gets its own job.
  const { data: existingAll } = await sb.from('jobs').select('id, status, pc_quote_number').eq('pc_job_id', surveyJobId).order('created_at', { ascending: false })
  const existing = (existingAll || []).find((j) => j.pc_quote_number === q.quote_number) || (existingAll || []).find((j) => !['paid', 'works_complete', 'lost', 'cancelled'].includes(j.status)) || null
  if (existing) {
    await sb.from('jobs').update({ scope, works_value: value, pc_quote_number: q.quote_number, ...(order?.est_start ? { scheduled_date: order.est_start } : {}), ...(order?.est_days ? { works_days: order.est_days } : {}) }).eq('id', existing.id)
    await sb.from('survey_jobs').update({ group_job_id: existing.id }).eq('id', surveyJobId)
    return existing.id
  }

  const { data: people } = await sb.from('profiles').select('id, full_name').neq('active', false)
  const lewis = people?.find((p) => /^lewis/i.test(p.full_name || ''))?.id || null
  const { data: num } = await sb.rpc('next_number', { p_division: division.id, p_kind: 'job' })
  const row = {
    division_id: division.id, job_number: num, status: 'accepted', priority: 'standard', source: 'Survey quote',
    customer_name: pj.customer_name, customer_phone: pj.customer_phone || '', customer_email: pj.customer_email || '',
    address: pj.property_address, postcode: pj.property_postcode,
    reported: [sd?.primary_cause, sd?.summary_findings, order?.notes ? `Order notes: ${order.notes}` : null, order?.guarantee?.length ? `Guarantee: ${order.guarantee.join(', ')}` : null, order?.works_address ? `Works address: ${order.works_address}` : null].filter(Boolean).join(' - ').slice(0, 2000) || pj.notes || null,
    scheduled_date: order?.est_start || pj.works_start_date || null, scheduled_time: null, works_days: Math.max(1, Number(order?.est_days || pj.works_days) || 1),
    works_value: value, scope, owner_id: lewis, pc_job_id: pj.id, pc_quote_number: q.quote_number,
    next_action: 'Plan the works: dates, crew, materials',
  }
  const { data: j, error } = await sb.from('jobs').insert(row).select('id').single()
  if (error) throw error
  const mats = (sd?.materials || []).filter((m) => m && (m.item || m.description)).map((m) => ({
    job_id: j.id, division_id: division.id, description: `${m.item || m.description}${m.unit ? ` (${m.unit})` : ''}`.slice(0, 200),
    supplier: '', qty: Number(m.quantity || m.qty) || 1, unit_cost: 0, source: 'office', status: 'to_order',
  }))
  if (mats.length) await sb.from('materials').insert(mats)
  await logActivity(j.id, division.id, 'System', `Works from quote ${q.quote_number} accepted (${pj.job_number}) - £${value.toFixed(2)} ex VAT. Survey: /pc/admin/job/${pj.id}`)
  await sb.from('survey_jobs').update({ group_job_id: j.id }).eq('id', surveyJobId)
  return j.id
}
