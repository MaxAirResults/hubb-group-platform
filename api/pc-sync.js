import { admin, requireUser, canManage } from './_lib/supabaseAdmin.js'
import { logActivity } from './_lib/jobs.js'

export const maxDuration = 60

// Property Care works come from the survey app (hubb-survey.vercel.app): when
// a quote is accepted there, the job appears here as works to plan - the
// customer, the accepted scope, the value, the surveyor's materials estimate.
// Stage changes here are written back to the survey app's pipeline so the two
// agree. Read-only on the survey app except that one column. Runs every half
// hour (cron) and from the "Sync from survey app" button.
//   GET  /api/pc-sync?secret=<CRON_SECRET>[&dry=1]
//   POST /api/pc-sync   (a signed-in Property Care admin)
const PC_URL = process.env.PC_SUPABASE_URL, PC_KEY = process.env.PC_SUPABASE_SERVICE_KEY
const PC_APP = 'https://hubb-survey.vercel.app'
const WORKS_STAGES = ['accepted', 'works_booked', 'works_in_progress', 'works_complete']
const toGroup = { accepted: 'accepted', works_booked: 'works_booked', works_in_progress: 'in_progress', works_complete: 'works_complete', paid: 'paid', lost: 'lost' }
const toPc = { accepted: 'accepted', materials: 'accepted', works_booked: 'works_booked', in_progress: 'works_in_progress', snagging: 'works_in_progress', works_complete: 'works_complete', paid: 'paid', lost: 'lost' }
const rank = (k) => ['accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid'].indexOf(k)

async function pc(path, method = 'GET', body) {
  const r = await fetch(`${PC_URL}/rest/v1/${path}`, { method, headers: { apikey: PC_KEY, Authorization: `Bearer ${PC_KEY}`, 'Content-Type': 'application/json', Prefer: method === 'PATCH' ? 'return=minimal' : 'return=representation' }, body: body ? JSON.stringify(body) : undefined })
  if (!r.ok) throw new Error(`survey app ${path.split('?')[0]}: ${r.status} ${(await r.text()).slice(0, 200)}`)
  const t = await r.text(); return t ? JSON.parse(t) : null
}

export default async function handler(req, res) {
  const byCron = process.env.CRON_SECRET && (req.query?.secret === process.env.CRON_SECRET || req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`)
  const sb = admin()
  const { data: division } = await sb.from('divisions').select('id, name, slug').eq('slug', 'property_care').maybeSingle()
  if (!division) return res.status(500).json({ error: 'No Property Care division' })
  let who = 'System'
  if (!byCron) {
    let caller
    try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
    if (!canManage(caller, division.id)) return res.status(403).json({ error: 'Property Care admin only' })
    who = caller.profile?.full_name || 'Office'
  }
  if (!PC_URL || !PC_KEY) return res.status(500).json({ error: 'PC_SUPABASE_URL / PC_SUPABASE_SERVICE_KEY are not set' })
  const dry = Boolean(req.query?.dry)
  try {
    const [pcJobs, quotes, lines, surveys] = await Promise.all([
      pc('survey_jobs?select=id,job_number,status,pipeline_stage,customer_name,customer_email,customer_phone,property_address,property_postcode,works_start_date,works_days,payment_received_at,notes&order=created_at'),
      pc('quotes?select=id,job_id,quote_number,customer_response,subtotal,total_inc_vat,approved_at,sent_to_customer_at,created_at'),
      pc('quote_lines?select=id,job_id,quote_id,description,specification,quantity,unit,unit_price,sort_order,is_ibg,is_survey_credit'),
      pc('survey_data?select=job_id,materials,summary_findings,primary_cause'),
    ])
    const { data: ours } = await sb.from('jobs').select('id, job_number, status, pc_job_id, works_value, scope').eq('division_id', division.id).not('pc_job_id', 'is', null)
    const { data: people } = await sb.from('profiles').select('id, full_name').neq('active', false)
    const lewis = people?.find((p) => /^lewis/i.test(p.full_name || ''))?.id || null
    const have = new Map((ours || []).map((j) => [j.pc_job_id, j]))
    const created = [], updated = [], wrote = []
    for (const pj of pcJobs || []) {
      const stage = pj.pipeline_stage || ''
      let accepted = (quotes || []).filter((q) => q.job_id === pj.id && q.customer_response === 'accepted')
      // The office often moves a job into works after a verbal yes, so nobody
      // pressed Accept. Fall back to the latest approved quote, sent ones first.
      if (!accepted.length && WORKS_STAGES.includes(stage)) {
        const approved = (quotes || []).filter((q) => q.job_id === pj.id && q.approved_at)
          .sort((a, b) => (b.sent_to_customer_at ? 1 : 0) - (a.sent_to_customer_at ? 1 : 0) || String(b.created_at).localeCompare(String(a.created_at)))
        accepted = approved.slice(0, 1)
      }
      const isWorks = WORKS_STAGES.includes(stage) || (accepted.length > 0 && !['lost', 'paid'].includes(stage) && !['declined', 'cancelled'].includes(pj.status))
      const mine = have.get(pj.id)
      if (!isWorks && !mine) continue
      const scope = accepted.flatMap((q) => (lines || []).filter((l) => l.quote_id === q.id && !l.is_ibg && !l.is_survey_credit)).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
        .map((l) => ({ description: l.description, spec: l.specification || '', qty: Number(l.quantity) || 1, unit: l.unit || 'item', unit_price: Number(l.unit_price) || 0 }))
      const value = Math.round(scope.reduce((t, l) => t + l.qty * l.unit_price, 0) * 100) / 100
      const sd = (surveys || []).find((x) => x.job_id === pj.id)
      if (!mine) {
        if (!isWorks) continue
        const status = toGroup[stage] || 'accepted'
        const row = { division_id: division.id, status, priority: 'standard', source: 'Survey app', customer_name: pj.customer_name, customer_phone: pj.customer_phone || '', customer_email: pj.customer_email || '',
          address: pj.property_address, postcode: pj.property_postcode, reported: [sd?.primary_cause, sd?.summary_findings].filter(Boolean).join(' - ').slice(0, 2000) || pj.notes || null,
          scheduled_date: pj.works_start_date || null, scheduled_time: null, works_days: Math.max(1, Number(pj.works_days) || 1), works_value: value, scope, owner_id: lewis,
          pc_job_id: pj.id, pc_quote_number: accepted[0]?.quote_number || null, next_action: status === 'accepted' ? 'Plan the works: dates, crew, materials' : null }
        created.push({ customer: pj.customer_name, status, value, materials: (sd?.materials || []).length })
        if (dry) continue
        const { data: num } = await sb.rpc('next_number', { p_division: division.id, p_kind: 'job' })
        const { data: j, error } = await sb.from('jobs').insert({ ...row, job_number: num }).select('id').single(); if (error) throw error
        const mats = (sd?.materials || []).filter((m) => m && (m.item || m.description)).map((m) => ({ job_id: j.id, division_id: division.id, description: `${m.item || m.description}${m.unit ? ` (${m.unit})` : ''}`.slice(0, 200), supplier: '', qty: Number(m.quantity || m.qty) || 1, unit_cost: 0, source: 'office', status: 'to_order' }))
        if (mats.length) await sb.from('materials').insert(mats)
        await logActivity(j.id, division.id, 'System', `Works from the survey app: ${pj.job_number}${accepted[0] ? `, quote ${accepted[0].quote_number} accepted` : ''} - £${value.toFixed(2)} ex VAT${mats.length ? `, ${mats.length} materials estimated by the surveyor` : ''}. ${PC_APP}/admin/job/${pj.id}`)
      } else {
        // the survey app marked it paid or lost: mirror that; a changed quote updates the scope while we are still planning
        const patch = {}
        if (stage === 'paid' && mine.status !== 'paid') patch.status = 'paid'
        if (stage === 'lost' && !['lost', 'paid'].includes(mine.status)) patch.status = 'lost'
        if (['accepted', 'materials'].includes(mine.status) && value && value !== Number(mine.works_value)) { patch.works_value = value; patch.scope = scope }
        if (Object.keys(patch).length) { updated.push({ customer: pj.customer_name, ...patch, scope: undefined }); if (!dry) { await sb.from('jobs').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', mine.id); if (patch.status) await logActivity(mine.id, division.id, 'System', `Survey app says ${patch.status} - matched`) } }
        // our stage runs ahead of the survey app's: write it back
        const want = toPc[mine.status]
        if (want && want !== stage && rank(want) > rank(stage) && !['paid', 'lost'].includes(stage)) {
          wrote.push({ customer: pj.customer_name, from: stage || '-', to: want })
          if (!dry) await pc(`survey_jobs?id=eq.${pj.id}`, 'PATCH', { pipeline_stage: want, updated_at: new Date().toISOString(), ...(want === 'works_booked' ? { works_booked_date: new Date().toISOString().slice(0, 10) } : {}), ...(want === 'works_complete' ? { practical_completion_date: new Date().toISOString().slice(0, 10) } : {}) })
        }
      }
    }
    return res.status(200).json({ ok: true, dry, created, updated, wrote_back: wrote, by: who })
  } catch (e) {
    console.error('pc-sync', e)
    return res.status(500).json({ error: e.message })
  }
}
