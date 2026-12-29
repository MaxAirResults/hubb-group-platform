// The To do list: everything that needs a human, worked out from the data
// every time it is asked for. Nothing here is stored except snoozes and
// "done" marks (todo_state). Shared by the office page and the morning digest.
//
// Each item: { id, kind, division_id, section, title, detail, customer, phone, email, postcode,
//              to (app link), owner_id, due (YYYY-MM-DD|null), age_days, value (inc VAT £|null), severity }
// severity: 'overdue' | 'today' | 'soon' | 'info'

const DAY = 86400000
const iso = (d) => new Date(d).toISOString().slice(0, 10)
const today = () => iso(Date.now())
const addDays = (d, n) => iso(new Date(d).getTime() + n * DAY)
const daysSince = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / DAY) : null)
const nextWorkingDay = (d) => { let t = new Date(d); do { t = new Date(t.getTime() + DAY) } while ([0, 6].includes(t.getDay())); return iso(t) }
const sev = (due) => (!due ? 'info' : due < today() ? 'overdue' : due === today() ? 'today' : 'soon')
const WORKS_WON = ['accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid']

export async function computeTodo(sb, { divisionIds = null } = {}) {
  const inDiv = (q, col = 'division_id') => (divisionIds ? q.in(col, divisionIds) : q)
  const { data: divs } = await sb.from('divisions').select('id, slug, name')
  const pcId = divs?.find((d) => d.slug === 'property_care')?.id || null
  const pc = pcId && (!divisionIds || divisionIds.includes(pcId))
  const [{ data: jobs }, { data: invoices }, { data: sjobs }, { data: quotes }, { data: orders }, { data: sdata }, { data: visits }, { data: state }, { data: failed }] = await Promise.all([
    inDiv(sb.from('jobs').select('id, job_number, division_id, status, customer_name, customer_phone, customer_email, postcode, scheduled_date, works_days, owner_id, assigned_to, next_action, works_value, pc_job_id, created_at, updated_at')),
    inDiv(sb.from('invoices').select('id, job_id, division_id, number, status, total, raised_at, created_at, ghl_invoice_id')),
    pc ? sb.from('survey_jobs').select('id, job_number, customer_name, customer_phone, customer_email, property_postcode, status, pipeline_stage, survey_type, survey_date, assigned_surveyor_id, survey_fee_paid_at, report_payment_requested_at, survey_fee_ex_vat, xero_deposit_invoice_id, deposit_paid_at, xero_balance_invoice_id, balance_paid_at, group_job_id, updated_at') : { data: [] },
    pc ? sb.from('quotes').select('id, job_id, quote_number, status, total_inc_vat, submitted_for_approval_at, approved_at, rejected_at, sent_to_customer_at, customer_response, valid_until, created_at') : { data: [] },
    pc ? sb.from('quote_orders').select('quote_id, job_id, order_number, signed_at, est_start') : { data: [] },
    pc ? sb.from('survey_data').select('job_id, completed_at, sheet') : { data: [] },
    inDiv(sb.from('visits').select('job_id, date'), 'job_id').limit(2000).then((r) => r).catch(() => ({ data: [] })),
    sb.from('todo_state').select('*'),
    inDiv(sb.from('messages').select('id, job_id, division_id, channel, status, created_at')).eq('status', 'failed').gte('created_at', addDays(Date.now(), -7)),
  ])
  const st = Object.fromEntries((state || []).map((s) => [s.item_id, s]))
  const items = []
  const push = (it) => {
    const s = st[it.id]
    if (s?.done_at) return
    if (s?.snoozed_until && s.snoozed_until > today()) { items.push({ ...it, severity: 'snoozed', snoozed_until: s.snoozed_until }); return }
    items.push({ ...it, severity: it.severity || sev(it.due) })
  }
  const jobBy = Object.fromEntries((jobs || []).map((j) => [j.id, j]))
  const jobByPc = Object.fromEntries((jobs || []).filter((j) => j.pc_job_id).map((j) => [j.pc_job_id, j]))
  const divName = (id) => divs?.find((d) => d.id === id)?.name || ''

  // ── Property Care: surveys and quotes ────────────────────────────
  for (const j of sjobs || []) {
    if (j.status === 'cancelled' || ['lost', 'paid'].includes(j.pipeline_stage)) continue
    const base = { division_id: pcId, customer: j.customer_name, phone: j.customer_phone, email: j.customer_email, postcode: j.property_postcode, to: `/office/surveys/job/${j.id}`, owner_id: j.assigned_surveyor_id, section: j.survey_type === 'free' ? 'Free surveys' : 'Paid surveys' }
    const qs = (quotes || []).filter((q) => q.job_id === j.id)
    const sd = (sdata || []).find((x) => x.job_id === j.id)
    const won = WORKS_WON.includes(j.pipeline_stage) || qs.some((q) => q.customer_response === 'accepted')
    const order = (orders || []).find((o) => o.job_id === j.id)

    if (j.survey_date && j.survey_date < today() && ['booked', 'in_progress'].includes(j.status) && !sd?.completed_at)
      push({ ...base, id: `survey_overdue:${j.id}`, kind: 'survey_overdue', title: 'Survey date passed, not completed', detail: `Booked ${j.survey_date}`, due: j.survey_date, age_days: daysSince(j.survey_date) })
    if (!j.assigned_surveyor_id && j.survey_date && j.survey_date >= today())
      push({ ...base, id: `survey_unassigned:${j.id}`, kind: 'survey_unassigned', title: 'Survey has no surveyor', detail: `Booked ${j.survey_date}`, due: today() })

    for (const q of qs) {
      const qb = { ...base, value: Number(q.total_inc_vat) || null }
      if (q.submitted_for_approval_at && !q.approved_at && !q.rejected_at)
        push({ ...qb, id: `quote_approve:${q.id}`, kind: 'quote_approve', title: `Approve quote ${q.quote_number}`, detail: `Waiting since ${iso(q.submitted_for_approval_at)}`, due: today(), age_days: daysSince(q.submitted_for_approval_at) })
      if (q.approved_at && !q.sent_to_customer_at && !q.customer_response)
        push({ ...qb, id: `quote_send:${q.id}`, kind: 'quote_send', title: `Send approved quote ${q.quote_number}`, detail: `Approved ${iso(q.approved_at)}`, due: addDays(q.approved_at, 1), age_days: daysSince(q.approved_at) })
      if (q.sent_to_customer_at && !q.customer_response && !won) {
        const age = daysSince(q.sent_to_customer_at)
        const expired = q.valid_until && q.valid_until < today()
        const step = age >= 14 ? 'third' : age >= 7 ? 'second' : 'first'
        if (expired) push({ ...qb, id: `quote_expired:${q.id}`, kind: 'quote_expired', title: `Quote ${q.quote_number} expired, re-quote or close`, detail: `Sent ${iso(q.sent_to_customer_at)}, valid until ${q.valid_until}`, due: q.valid_until, age_days: age })
        else if (age >= 3) push({ ...qb, id: `quote_chase:${q.id}`, kind: 'quote_chase', title: `Chase quote ${q.quote_number} (${step} follow-up)`, detail: `Sent ${iso(q.sent_to_customer_at)}, ${age} days ago${q.valid_until ? `, valid until ${q.valid_until}` : ''}`, due: addDays(q.sent_to_customer_at, age >= 14 ? 14 : age >= 7 ? 7 : 3), age_days: age })
      }
    }

    const surveyed = sd?.completed_at || ['surveyed', 'survey_paid', 'report_sent', 'quote_requested'].includes(j.pipeline_stage)
    if (surveyed && !qs.length && !won && sd?.sheet?.outcome !== 'no_works') {
      const next = sd?.sheet?.next_step
      if (next === 'thinking' && sd?.sheet?.follow_up_on)
        push({ ...base, id: `followup:${j.id}`, kind: 'followup', title: 'Follow up: customer was thinking it over', detail: `${sd.sheet.price_given ? `Price given £${Number(sd.sheet.price_given).toFixed(0)}. ` : ''}Agreed follow-up ${sd.sheet.follow_up_on}`, due: sd.sheet.follow_up_on, value: Number(sd.sheet.price_given) || null })
      else if (j.survey_type === 'free' && next === 'price_today')
        push({ ...base, id: `price_given:${j.id}`, kind: 'quote_needed', title: 'Price given on site, no quote in the app', detail: `David gave £${Number(sd.sheet.price_given || 0).toFixed(0)} on ${sd.completed_at ? iso(sd.completed_at) : j.survey_date}`, due: addDays(sd.completed_at || j.survey_date || Date.now(), 1), value: Number(sd.sheet.price_given) || null })
      else if (j.survey_type !== 'free' && !(j.pipeline_stage === 'report_sent' && !sd?.sheet?.quote_requested && false))
        push({ ...base, id: `quote_needed:${j.id}`, kind: 'quote_needed', title: j.pipeline_stage === 'report_sent' ? 'Report sent, no quote yet' : 'Survey done, quote not built', detail: `Surveyed ${sd?.completed_at ? iso(sd.completed_at) : j.survey_date || ''}`, due: addDays(sd?.completed_at || j.survey_date || j.updated_at, j.pipeline_stage === 'report_sent' ? 5 : 2), age_days: daysSince(sd?.completed_at || j.survey_date) })
      else if (j.survey_type === 'free')
        push({ ...base, id: `quote_needed:${j.id}`, kind: 'quote_needed', title: 'Free survey done, no quote', detail: `Surveyed ${sd?.completed_at ? iso(sd.completed_at) : j.survey_date || ''}`, due: addDays(sd?.completed_at || j.survey_date || j.updated_at, 1) })
    }

    if (j.survey_type !== 'free' && surveyed && !j.survey_fee_paid_at && !won) {
      const fee = (j.survey_fee_ex_vat != null ? Number(j.survey_fee_ex_vat) : 399) * 1.2
      if (!j.report_payment_requested_at) push({ ...base, id: `fee_request:${j.id}`, kind: 'fee_request', title: 'Request the survey fee', detail: `Surveyed ${sd?.completed_at ? iso(sd.completed_at) : j.survey_date || ''}, report not yet released`, due: addDays(sd?.completed_at || j.survey_date || j.updated_at, 1), value: fee })
      else if (daysSince(j.report_payment_requested_at) >= 3) push({ ...base, id: `fee_chase:${j.id}`, kind: 'fee_chase', title: 'Chase the survey fee', detail: `Requested ${iso(j.report_payment_requested_at)}, ${daysSince(j.report_payment_requested_at)} days ago`, due: addDays(j.report_payment_requested_at, 3), value: fee, age_days: daysSince(j.report_payment_requested_at) })
    }

    if (won) {
      const wj = jobByPc[j.id] || (j.group_job_id ? jobBy[j.group_job_id] : null)
      if (!wj) push({ ...base, id: `works_missing:${j.id}`, kind: 'works_missing', title: 'Quote won but no job on the works board', detail: 'Open the job and mark the quote accepted again, or add the works by hand', due: today() })
      if (order?.signed_at && wj && !wj.scheduled_date) push({ ...base, id: `order_call:${j.id}`, kind: 'order_call', title: 'Call the customer to agree a start date', detail: `Order ${order.order_number} signed ${iso(order.signed_at)}; we promised a call the next working day`, due: nextWorkingDay(order.signed_at), owner_id: wj.owner_id, to: `/office/job/${wj.id}`, value: Number(wj.works_value) * 1.2 || null })
      if (j.xero_deposit_invoice_id && !j.deposit_paid_at && daysSince(j.updated_at) >= 7)
        push({ ...base, id: `deposit_chase:${j.id}`, kind: 'payment_chase', title: 'Deposit invoice unpaid', detail: 'Raised in Xero, no payment seen', due: today(), section: 'Remedial works' })
      if (j.xero_balance_invoice_id && !j.balance_paid_at && daysSince(j.updated_at) >= 14)
        push({ ...base, id: `balance_chase:${j.id}`, kind: 'payment_chase', title: 'Balance invoice unpaid', detail: 'Raised in Xero, no payment seen', due: today(), section: 'Remedial works' })
      if (wj?.status === 'works_complete' && !j.xero_balance_invoice_id)
        push({ ...base, id: `balance_raise:${j.id}`, kind: 'balance_raise', title: 'Works complete, raise the balance invoice', detail: `Finished ${iso(wj.updated_at)}`, due: addDays(wj.updated_at, 1), section: 'Remedial works', owner_id: wj.owner_id, value: Number(wj.works_value) * 1.2 || null, age_days: daysSince(wj.updated_at) })
    }
  }

  // ── Works and leak jobs ──────────────────────────────────────────
  const lastVisit = {}
  for (const v of visits || []) if (!lastVisit[v.job_id] || v.date > lastVisit[v.job_id]) lastVisit[v.job_id] = v.date
  for (const j of jobs || []) {
    const isPc = j.division_id === pcId
    const base = { division_id: j.division_id, customer: j.customer_name, phone: j.customer_phone, email: j.customer_email, postcode: j.postcode, to: `/office/job/${j.id}`, owner_id: j.owner_id || j.assigned_to, section: isPc ? 'Remedial works' : divName(j.division_id), value: isPc && j.works_value ? Number(j.works_value) * 1.2 : null }
    if (isPc) {
      if (['accepted', 'materials'].includes(j.status) && !j.scheduled_date && daysSince(j.created_at) >= 3)
        push({ ...base, id: `works_book:${j.id}`, kind: 'works_book', title: 'Book the works', detail: `Won ${iso(j.created_at)}, no start date yet${j.next_action ? ` · ${j.next_action}` : ''}`, due: addDays(j.created_at, 3), age_days: daysSince(j.created_at) })
      if (j.status === 'works_booked' && j.scheduled_date && j.scheduled_date < today())
        push({ ...base, id: `works_notstarted:${j.id}`, kind: 'works_notstarted', title: 'Works start date passed, nothing logged', detail: `Was due to start ${j.scheduled_date}`, due: j.scheduled_date })
      if (['in_progress', 'snagging'].includes(j.status)) {
        const lv = lastVisit[j.id]
        if (!lv || daysSince(lv) >= 2) push({ ...base, id: `works_nolog:${j.id}`, kind: 'works_nolog', title: 'Works in progress, no day logged', detail: lv ? `Last day logged ${lv}` : 'No days logged at all', due: today(), severity: 'today' })
      }
    } else {
      // "Booked" with the date gone: if it has been invoiced it was done, just never moved; only flag the rest.
      const invoiced = (invoices || []).some((i) => i.job_id === j.id && i.status !== 'draft')
      if (j.status === 'booked' && j.scheduled_date && j.scheduled_date < addDays(Date.now(), -1) && !invoiced)
        push({ ...base, id: `leak_close:${j.id}`, kind: 'leak_close', title: 'Booked date passed, job not closed off', detail: `Was booked for ${j.scheduled_date}. Mark it done, re-book or cancel`, due: j.scheduled_date, age_days: daysSince(j.scheduled_date) })
    }
  }
  for (const i of invoices || []) {
    if (i.status !== 'raised') continue
    const j = jobBy[i.job_id]
    const age = daysSince(i.raised_at || i.created_at)
    if (!i.ghl_invoice_id && age >= 0 && (Date.now() - new Date(i.raised_at || i.created_at).getTime()) > 10 * 60000)
      push({ division_id: i.division_id, id: `inv_unsent:${i.id}`, kind: 'inv_unsent', title: `Invoice ${i.number} raised but never sent`, detail: 'No GHL invoice behind it. Open the job and send it', customer: j?.customer_name, phone: j?.customer_phone, postcode: j?.postcode, to: `/office/job/${i.job_id}`, due: today(), value: Number(i.total) || null, section: divName(i.division_id) })
    else if (age >= 7)
      push({ division_id: i.division_id, id: `inv_chase:${i.id}`, kind: 'payment_chase', title: `Chase invoice ${i.number}`, detail: `Raised ${iso(i.raised_at || i.created_at)}, ${age} days unpaid`, customer: j?.customer_name, phone: j?.customer_phone, email: j?.customer_email, postcode: j?.postcode, to: `/office/job/${i.job_id}`, due: addDays(i.raised_at || i.created_at, 7), value: Number(i.total) || null, age_days: age, section: divName(i.division_id), owner_id: j?.owner_id || j?.assigned_to })
  }
  for (const m of failed || []) {
    const j = jobBy[m.job_id]
    push({ division_id: m.division_id, id: `msg_failed:${m.id}`, kind: 'msg_failed', title: `${m.channel} message failed`, detail: `Failed ${iso(m.created_at)}`, customer: j?.customer_name, phone: j?.customer_phone, to: j ? `/office/job/${j.id}` : '/office', due: today(), section: divName(m.division_id) })
  }

  const order = { overdue: 0, today: 1, soon: 2, info: 3, snoozed: 4 }
  items.sort((a, b) => order[a.severity] - order[b.severity] || String(a.due || '9').localeCompare(String(b.due || '9')) || (b.value || 0) - (a.value || 0))
  return items
}
