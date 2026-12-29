import { sendBrandedEmail } from './email.js'

// The balance is paid: thank the customer, ask for a review, and put "issue the
// guarantee" on the team's To do so it is never forgotten.
export async function onWorksPaid(sb, { surveyJobId, via }) {
  const { data: job } = await sb.from('survey_jobs').select('*').eq('id', surveyJobId).single()
  if (!job) return { skipped: 'no job' }
  const { data: already } = await sb.from('audit_log').select('id').eq('job_id', job.id).eq('action', 'review_request_sent').limit(1)
  if (already?.length) return { skipped: 'already done' }
  const review = process.env.REVIEW_URL || ''
  const first = (job.customer_name || '').split(' ')[0] || 'there'
  const body = `Hi ${first},\n\nThank you for choosing HUBB Group Property Care for the works at ${job.property_address}. Your final payment has come through and your job is now complete.\n\nYour guarantee certificate will follow from the office shortly.\n\nIf you were happy with the team, a short Google review would mean a great deal to us and helps other homeowners find us.${review ? `\n\nLeave a review here: ${review}` : ''}\n\nIf anything is not right, please reply to this email or call 01206 636442 and we will sort it.\n\nKind regards,\nHUBB Group Property Care`
  let sent = false
  if (job.customer_email) { try { await sendBrandedEmail({ to: job.customer_email, subject: 'Thank you from HUBB Group Property Care', body, jobId: job.id }); sent = true } catch (e) { console.error('review email', e.message) } }
  await sb.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'review_request_sent', detail: sent ? `Thank-you and review request emailed after the balance was paid (${via || 'payment'})` : 'Balance paid; no email on file so no review request went out' })
  // Guarantee: a To do for the office, due in 3 days
  const { data: division } = await sb.from('divisions').select('id').eq('name', 'Property Care').maybeSingle()
  const due = new Date(); due.setDate(due.getDate() + 3)
  const { data: exists } = await sb.from('tasks').select('id').eq('job_id', job.id).ilike('title', 'Issue guarantee%').is('done_at', null).limit(1)
  if (division && !exists?.length) await sb.from('tasks').insert({ division_id: division.id, title: 'Issue guarantee certificate - works paid', customer_name: job.customer_name, job_kind: 'survey', job_id: job.id, due: due.toISOString().slice(0, 10) })
  const { data: staff } = await sb.from('pc_profiles').select('id').in('role', ['admin', 'owner', 'manager'])
  if (staff?.length) await sb.from('notifications').insert(staff.map((s) => ({ user_id: s.id, job_id: job.id, type: 'works_paid', message: `✅ ${job.customer_name} paid the balance. Guarantee to issue - on To do.` })))
  return { ok: true, sent }
}

// Day-before reminder for remedial works booked in the app. Runs from the daily digest.
export async function sendWorksReminders(sb) {
  const t = new Date(); t.setDate(t.getDate() + 1); const tomorrow = new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const { data: jobs } = await sb.from('jobs').select('id, pc_job_id, customer_name, customer_email, address, postcode, scheduled_date, scheduled_time, works_days, assigned_to').eq('scheduled_date', tomorrow).not('pc_job_id', 'is', null).in('status', ['works_booked', 'accepted', 'materials', 'booked'])
  let sent = 0
  for (const wj of jobs || []) {
    if (!wj.customer_email) continue
    const { data: dup } = await sb.from('audit_log').select('id').eq('job_id', wj.pc_job_id).eq('action', 'works_reminder_sent').gte('created_at', new Date(Date.now() - 36 * 3600e3).toISOString()).limit(1)
    if (dup?.length) continue
    const { data: lead } = wj.assigned_to ? await sb.from('pc_profiles').select('full_name').eq('id', wj.assigned_to).maybeSingle() : { data: null }
    const first = (wj.customer_name || '').split(' ')[0] || 'there'
    const body = `Hi ${first},\n\nA reminder that our team will be with you tomorrow${wj.scheduled_time ? ` from around ${wj.scheduled_time}` : ' in the morning'} to start the works at ${wj.address}${wj.works_days > 1 ? `, expected to take ${wj.works_days} days` : ''}.${lead?.full_name ? ` ${lead.full_name.split(' ')[0]} will be leading the job.` : ''}\n\nPlease make sure we can get in, that any furniture in the work areas has been moved where possible, and that there is somewhere for one van to park.\n\nAny problem, call 01206 636442.\n\nKind regards,\nHUBB Group Property Care`
    try { await sendBrandedEmail({ to: wj.customer_email, subject: `See you tomorrow - works at ${wj.address}`, body, jobId: wj.pc_job_id }); sent++ } catch (e) { console.error('reminder', e.message); continue }
    await sb.from('audit_log').insert({ job_id: wj.pc_job_id, user_id: null, action: 'works_reminder_sent', detail: `Day-before reminder emailed for works on ${wj.scheduled_date}` })
  }
  return { tomorrow, sent, candidates: (jobs || []).length }
}
