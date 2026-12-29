// Read-only tools for the app-wide assistant. Every tool is scoped to the
// division the person is looking at (or all divisions for the group owner),
// and covers both sides of Property Care: survey jobs and quotes as well as
// the works board, invoices and pay.
import { getKnowledge, formatKnowledge } from '../_pc/lib/knowledge.js'
import { lookupDirective, formatDirectives } from '../_pc/lib/directives.js'

const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(Number(n) || 0)
const today = () => new Date().toISOString().slice(0, 10)
const addDays = (d, n) => new Date(new Date(d).getTime() + n * 86400000).toISOString().slice(0, 10)
const like = (s) => `%${String(s || '').replace(/[%_]/g, '').trim()}%`

export const TOOLS = [
  { name: 'find_customer', description: 'Find customers and jobs by name, postcode, phone or email across surveys and works. Returns matches with their section and current stage. Use this first when a question names a customer.', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'job_detail', description: 'Everything about one job: for a works job the crew, days on site, materials, invoices and pay; for a survey job the survey, quotes, order form and where it is in the pipeline. Pass the id returned by find_customer.', input_schema: { type: 'object', properties: { kind: { type: 'string', enum: ['works', 'survey'] }, id: { type: 'string' } }, required: ['kind', 'id'] } },
  { name: 'list_jobs', description: 'List jobs by stage. kind works: statuses accepted, materials, works_booked, in_progress, snagging, works_complete, paid, lost, booked, on_site, invoiced (leak side). kind survey: pipeline stages booked, surveyed, survey_paid, report_sent, quote_requested, quote_sent, accepted, works_booked, works_in_progress, works_complete, paid, lost; survey_type free or paid.', input_schema: { type: 'object', properties: { kind: { type: 'string', enum: ['works', 'survey'] }, status: { type: 'string' }, survey_type: { type: 'string', enum: ['free', 'paid'] }, limit: { type: 'integer' } }, required: ['kind'] } },
  { name: 'diary', description: 'What is on between two dates: surveys booked and works days scheduled, with who is doing them. Defaults to today.', input_schema: { type: 'object', properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } }, required: [] } },
  { name: 'money', description: 'Money picture for a period: invoices raised and paid, what is outstanding and from whom, quotes won and their value, survey fees unpaid.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: [] } },
  { name: 'pay_summary', description: 'Pay earned by each engineer or surveyor in a month (YYYY-MM), with the jobs behind it.', input_schema: { type: 'object', properties: { month: { type: 'string' }, person: { type: 'string' } }, required: ['month'] } },
  { name: 'price_list', description: 'Search the Property Care price list (names, prices ex VAT, units, minimum charges, guarantees).', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: [] } },
  { name: 'knowledge_lookup', description: 'HUBB facts from the knowledge base: services, guarantees, areas, policies, company details, common customer questions.', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'lookup_playbook', description: 'Pull one of the office message templates or SOP playbooks in full.', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
]

export async function exec(sb, name, input, ctx) {
  const divIds = ctx.divisionIds           // null = all
  const inDiv = (q) => (divIds ? q.in('division_id', divIds) : q)
  const pc = ctx.pcDivisionId && (!divIds || divIds.includes(ctx.pcDivisionId))

  if (name === 'find_customer') {
    const q = like(input.query)
    const [{ data: works }, { data: surveys }] = await Promise.all([
      inDiv(sb.from('jobs').select('id, job_number, customer_name, customer_phone, customer_email, address, postcode, status, scheduled_date, division_id')).or(`customer_name.ilike.${q},postcode.ilike.${q},customer_phone.ilike.${q},customer_email.ilike.${q},address.ilike.${q}`).limit(15),
      pc ? sb.from('survey_jobs').select('id, job_number, customer_name, customer_phone, customer_email, property_address, property_postcode, pipeline_stage, status, survey_type, survey_date, group_job_id').or(`customer_name.ilike.${q},property_postcode.ilike.${q},customer_phone.ilike.${q},customer_email.ilike.${q},property_address.ilike.${q}`).limit(15) : { data: [] },
    ])
    const out = [...(works || []).map((j) => `WORKS ${j.job_number} [id ${j.id}] ${j.customer_name}, ${j.address} ${j.postcode} - ${j.status}${j.scheduled_date ? `, ${j.scheduled_date}` : ''}`),
      ...(surveys || []).map((j) => `SURVEY (${j.survey_type === 'free' ? 'free' : 'paid'}) ${j.job_number} [id ${j.id}] ${j.customer_name}, ${j.property_address} ${j.property_postcode} - ${j.pipeline_stage || j.status}${j.survey_date ? `, survey ${j.survey_date}` : ''}${j.group_job_id ? ` (works job ${j.group_job_id})` : ''}`)]
    return out.length ? out.join('\n') : 'No customer or job matches that.'
  }

  if (name === 'job_detail') {
    if (input.kind === 'works') {
      const { data: j } = await inDiv(sb.from('jobs').select('*')).eq('id', input.id).maybeSingle()
      if (!j) return 'No such works job in your division.'
      const [{ data: visits }, { data: mats }, { data: invs }, { data: pay }, { data: people }, { data: acts }] = await Promise.all([
        sb.from('visits').select('day_no, date, profile_id, hours, summary, percent_complete').eq('job_id', j.id).order('date'),
        sb.from('materials').select('description, qty, unit_cost, status, paid_by').eq('job_id', j.id),
        sb.from('invoices').select('number, status, total, created_at').eq('job_id', j.id),
        sb.from('pay_items').select('profile_id, date, total, status, kind').eq('job_id', j.id),
        sb.from('profiles').select('id, full_name'),
        sb.from('activity').select('what, at').eq('job_id', j.id).order('at', { ascending: false }).limit(8),
      ])
      const nm = (id) => people?.find((p) => p.id === id)?.full_name || 'unknown'
      return [`${j.job_number} ${j.customer_name} - ${j.address}, ${j.postcode}. Status ${j.status}. Phone ${j.customer_phone || '-'}, email ${j.customer_email || '-'}.`,
        j.scheduled_date ? `Scheduled ${j.scheduled_date}${j.scheduled_time ? ' ' + j.scheduled_time : ''}, ${j.works_days || 1} day(s). Crew: ${nm(j.assigned_to)}${j.helper_id ? ' + ' + nm(j.helper_id) : ''}. Owner ${j.owner_id ? nm(j.owner_id) : '-'}.` : 'Not yet scheduled.',
        j.works_value ? `Works value ${gbp(j.works_value)} ex VAT. Next action: ${j.next_action || '-'}. Progress ${j.percent_complete || 0}%.` : '',
        j.reported ? `Reported: ${j.reported}` : '', (j.scope || []).length ? `Scope: ${j.scope.map((s) => `${s.description} (${s.qty} ${s.unit})`).join('; ')}` : '',
        (visits || []).length ? `Days: ${visits.map((v) => `${v.date} ${nm(v.profile_id)} ${v.hours || ''}h${v.summary ? ' - ' + v.summary : ''}`).join(' | ')}` : 'No days logged.',
        (mats || []).length ? `Materials: ${mats.map((m) => `${m.description} x${m.qty} ${m.status || ''}`).join('; ')}` : '',
        (invs || []).length ? `Invoices: ${invs.map((i) => `${i.number} ${i.status} ${gbp(i.total)}`).join('; ')}` : 'No invoices.',
        (pay || []).length ? `Pay: ${pay.map((p) => `${nm(p.profile_id)} ${p.date} ${gbp(p.total)} ${p.status}`).join('; ')}` : '',
        (acts || []).length ? `Recent: ${acts.map((a) => `${a.at.slice(0, 10)} ${a.what}`).join(' | ')}` : ''].filter(Boolean).join('\n')
    }
    if (!pc) return 'Survey jobs are Property Care only.'
    const { data: j } = await sb.from('survey_jobs').select('*').eq('id', input.id).maybeSingle()
    if (!j) return 'No such survey job.'
    const [{ data: sd }, { data: quotes }, { data: order }, { data: people }, { data: audit }] = await Promise.all([
      sb.from('survey_data').select('completed_at, primary_cause, summary_findings, severity, sheet').eq('job_id', j.id).maybeSingle(),
      sb.from('quotes').select('quote_number, status, total_inc_vat, deposit_amount, sent_to_customer_at, customer_response, valid_until, engine').eq('job_id', j.id).order('created_at'),
      sb.from('quote_orders').select('order_number, deposit_paid, deposit_method, guarantee, est_start, est_days, signed_at').eq('job_id', j.id).maybeSingle(),
      sb.from('pc_profiles').select('id, full_name'), sb.from('audit_log').select('action, detail, created_at').eq('job_id', j.id).order('created_at', { ascending: false }).limit(8),
    ])
    const nm = (id) => people?.find((p) => p.id === id)?.full_name || '-'
    return [`${j.job_number} ${j.customer_name} - ${j.property_address}, ${j.property_postcode}. ${j.survey_type === 'free' ? 'Free survey' : 'Paid survey'}, stage ${j.pipeline_stage || j.status}. Surveyor ${nm(j.assigned_surveyor_id)}, survey ${j.survey_date || 'not booked'}${j.survey_time ? ' ' + j.survey_time : ''}. Phone ${j.customer_phone || '-'}, email ${j.customer_email || '-'}.`,
      sd?.completed_at ? `Survey done ${sd.completed_at.slice(0, 10)}. Cause: ${sd.primary_cause || '-'}. Recommend: ${sd.summary_findings || '-'}${sd.sheet?.next_step ? `. Next step on the day: ${sd.sheet.next_step}` : ''}` : 'Survey not completed in the app.',
      j.survey_fee_paid_at ? `Survey fee paid ${j.survey_fee_paid_at.slice(0, 10)}.` : j.survey_type !== 'free' ? 'Survey fee not paid.' : '',
      (quotes || []).length ? `Quotes: ${quotes.map((q) => `${q.quote_number} ${q.status} ${gbp(q.total_inc_vat)} inc VAT${q.sent_to_customer_at ? ', sent ' + q.sent_to_customer_at.slice(0, 10) : ''}${q.valid_until ? ', valid to ' + q.valid_until : ''}`).join('; ')}` : 'No quotes.',
      order ? `Order ${order.order_number}: deposit ${gbp(order.deposit_paid)} by ${order.deposit_method || '-'}, guarantee ${(order.guarantee || []).join('/') || 'none'}, est start ${order.est_start || '-'} for ${order.est_days || '-'} days, signed ${order.signed_at?.slice(0, 10) || '-'}.` : '',
      j.group_job_id ? `On the works board as job id ${j.group_job_id} (use job_detail works for crew, days and invoices).` : '',
      j.deposit_paid_at ? `Deposit paid ${j.deposit_paid_at.slice(0, 10)}.` : '', j.balance_paid_at ? `Balance paid ${j.balance_paid_at.slice(0, 10)}.` : '',
      (audit || []).length ? `Recent: ${audit.map((a) => `${a.created_at.slice(0, 10)} ${a.detail || a.action}`).join(' | ')}` : ''].filter(Boolean).join('\n')
  }

  if (name === 'list_jobs') {
    const lim = Math.min(input.limit || 40, 100)
    if (input.kind === 'works') {
      let q = inDiv(sb.from('jobs').select('job_number, customer_name, postcode, status, scheduled_date, works_value, next_action')).order('scheduled_date', { ascending: true, nullsFirst: false }).limit(lim)
      if (input.status) q = q.eq('status', input.status)
      const { data } = await q
      return (data || []).map((j) => `${j.job_number} ${j.customer_name} ${j.postcode} - ${j.status}${j.scheduled_date ? ' ' + j.scheduled_date : ''}${j.works_value ? ' ' + gbp(j.works_value) : ''}${j.next_action ? ' - next: ' + j.next_action : ''}`).join('\n') || 'None.'
    }
    if (!pc) return 'Survey jobs are Property Care only.'
    let q = sb.from('survey_jobs').select('job_number, customer_name, property_postcode, pipeline_stage, status, survey_type, survey_date').order('survey_date', { ascending: false, nullsFirst: false }).limit(lim)
    if (input.status) q = q.eq('pipeline_stage', input.status)
    if (input.survey_type === 'free') q = q.eq('survey_type', 'free'); else if (input.survey_type === 'paid') q = q.neq('survey_type', 'free')
    const { data } = await q
    return (data || []).map((j) => `${j.job_number} ${j.customer_name} ${j.property_postcode} - ${j.pipeline_stage || j.status} (${j.survey_type === 'free' ? 'free' : 'paid'})${j.survey_date ? ' ' + j.survey_date : ''}`).join('\n') || 'None.'
  }

  if (name === 'diary') {
    const from = input.from || today(), to = input.to || from
    const [{ data: works }, { data: surveys }, { data: people }] = await Promise.all([
      inDiv(sb.from('jobs').select('job_number, customer_name, postcode, status, scheduled_date, scheduled_time, works_days, assigned_to, helper_id')).not('scheduled_date', 'is', null).lte('scheduled_date', to).gte('scheduled_date', addDays(from, -30)),
      pc ? sb.from('survey_jobs').select('job_number, customer_name, property_postcode, survey_date, survey_time, assigned_surveyor_id, survey_type, status').gte('survey_date', from).lte('survey_date', to).neq('status', 'cancelled') : { data: [] },
      sb.from('profiles').select('id, full_name'),
    ])
    const nm = (id) => people?.find((p) => p.id === id)?.full_name || 'unassigned'
    const w = (works || []).filter((j) => { const end = addDays(j.scheduled_date, (j.works_days || 1) - 1); return j.scheduled_date <= to && end >= from && !['paid', 'lost'].includes(j.status) })
    const lines = [...w.map((j) => `WORKS ${j.scheduled_date}${j.scheduled_time ? ' ' + j.scheduled_time : ''} (${j.works_days || 1}d) ${j.customer_name} ${j.postcode} - ${nm(j.assigned_to)}${j.helper_id ? ' + ' + nm(j.helper_id) : ''} - ${j.status}`),
      ...(surveys || []).map((s) => `SURVEY ${s.survey_date}${s.survey_time ? ' ' + s.survey_time : ''} ${s.customer_name} ${s.property_postcode} - ${nm(s.assigned_surveyor_id)} (${s.survey_type === 'free' ? 'free' : 'paid'})`)].sort()
    return lines.length ? lines.join('\n') : `Nothing in the diary ${from === to ? 'on ' + from : from + ' to ' + to}.`
  }

  if (name === 'money') {
    const from = input.from || addDays(today(), -30), to = input.to || today()
    const [{ data: invs }, { data: quotes }, { data: fees }] = await Promise.all([
      inDiv(sb.from('invoices').select('number, status, total, created_at, job_id, jobs(customer_name)')).gte('created_at', from).lte('created_at', to + 'T23:59:59'),
      pc ? sb.from('quotes').select('quote_number, total_inc_vat, customer_responded_at, survey_jobs(customer_name)').eq('customer_response', 'accepted').gte('customer_responded_at', from).lte('customer_responded_at', to + 'T23:59:59') : { data: [] },
      pc ? sb.from('survey_jobs').select('job_number, customer_name, pipeline_stage').in('pipeline_stage', ['surveyed', 'quote_requested']).is('survey_fee_paid_at', null).neq('survey_type', 'free').neq('status', 'cancelled') : { data: [] },
    ])
    const raised = (invs || []).filter((i) => i.status !== 'draft'), paid = raised.filter((i) => i.status === 'paid'), out = raised.filter((i) => i.status === 'raised')
    const sum = (a) => a.reduce((t, i) => t + (Number(i.total) || 0), 0)
    return [`${from} to ${to}:`, `Invoices raised ${raised.length} (${gbp(sum(raised))}), paid ${paid.length} (${gbp(sum(paid))}), outstanding ${out.length} (${gbp(sum(out))})${out.length ? ': ' + out.map((i) => `${i.jobs?.customer_name} ${i.number} ${gbp(i.total)}`).join('; ') : ''}.`,
      pc ? `Quotes won ${quotes?.length || 0} worth ${gbp((quotes || []).reduce((t, q) => t + (Number(q.total_inc_vat) || 0), 0))} inc VAT${quotes?.length ? ': ' + quotes.map((q) => `${q.survey_jobs?.customer_name} ${q.quote_number}`).join('; ') : ''}.` : '',
      pc && fees?.length ? `Survey fees unpaid: ${fees.map((f) => f.customer_name).join(', ')}.` : ''].filter(Boolean).join('\n')
  }

  if (name === 'pay_summary') {
    const m = input.month; const from = `${m}-01`, to = addDays(`${m}-01`, 32).slice(0, 7) + '-01'
    const [{ data: pay }, { data: people }] = await Promise.all([inDiv(sb.from('pay_items').select('profile_id, date, total, status, kind, job_id, jobs(customer_name, job_number)')).gte('date', from).lt('date', to), sb.from('profiles').select('id, full_name')])
    const nm = (id) => people?.find((p) => p.id === id)?.full_name || 'unknown'
    const by = {}
    for (const p of pay || []) { const n = nm(p.profile_id); if (input.person && !n.toLowerCase().includes(input.person.toLowerCase())) continue; (by[n] = by[n] || []).push(p) }
    return Object.entries(by).map(([n, rows]) => `${n}: ${gbp(rows.reduce((t, r) => t + (Number(r.total) || 0), 0))} over ${rows.length} item(s)${input.person ? ' - ' + rows.map((r) => `${r.date} ${r.jobs?.customer_name || r.kind} ${gbp(r.total)} ${r.status}`).join('; ') : ''}`).join('\n') || `No pay recorded for ${m}.`
  }

  if (name === 'price_list') {
    let q = sb.from('pricing_templates').select('description, specification, unit, unit_price, min_charge, vat_rate, guarantee, category').eq('active', true).order('category').limit(40)
    if (input.query) q = q.or(`description.ilike.${like(input.query)},specification.ilike.${like(input.query)},category.ilike.${like(input.query)}`)
    const { data } = await q
    return (data || []).map((p) => `${p.description} (${p.category}): ${p.unit_price == null ? 'no price yet' : gbp(p.unit_price) + ' per ' + p.unit}${p.min_charge ? ', min ' + gbp(p.min_charge) : ''}${p.guarantee ? ', guarantee ' + p.guarantee : ''}`).join('\n') || 'Nothing matches.'
  }

  if (name === 'knowledge_lookup') return formatKnowledge(await getKnowledge({ query: input.query })) || 'Nothing in the knowledge base for that.'
  if (name === 'lookup_playbook') return formatDirectives(await lookupDirective({ query: input.query })) || 'No template or playbook matches.'
  return `Unknown tool ${name}`
}
