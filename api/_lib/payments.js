import { logActivity, queueMessage } from './jobs.js'

// Server-side twin of the app's markPaid (src/data/dbStore.js): used when the
// payment is seen by a server function (GHL says the invoice is paid). Marks
// the invoice, releases the engineer pay it covers and, once the job is done
// and every invoice on it is paid, sends the report.
export async function settleInvoice(sb, inv, { via = 'ghl', byLabel = 'GHL' } = {}) {
  if (!inv || inv.status === 'paid') return false
  const { data: job } = await sb.from('jobs').select('*').eq('id', inv.job_id).maybeSingle()
  const { data: division } = await sb.from('divisions').select('*').eq('id', inv.division_id).maybeSingle()
  if (!job || !division) return false
  const now = new Date().toISOString(), today = now.slice(0, 10)
  await sb.from('invoices').update({ status: 'paid', paid_at: now, paid_via: via, ghl_status: 'paid' }).eq('id', inv.id)
  let heldQ = sb.from('pay_items').select('id, profile_id, total, visit_id').eq('job_id', job.id).eq('status', 'held')
  if (inv.visit_id) heldQ = heldQ.eq('visit_id', inv.visit_id)
  const { data: held } = await heldQ
  for (const h of held || []) await sb.from('pay_items').update({ status: 'due', earned: today }).eq('id', h.id)
  const { data: others } = await sb.from('invoices').select('id').eq('job_id', job.id).neq('id', inv.id).eq('status', 'raised')
  const jobDone = !['booked', 'on_site'].includes(job.status)
  const allPaid = jobDone && !(others || []).length
  await logActivity(job.id, division.id, byLabel, `Payment received${inv.number ? ` for ${inv.number}` : ''}${inv.ghl_invoice_number ? ` (GHL invoice ${inv.ghl_invoice_number})` : ''}`)
  const tm = division.billing === 'time_and_materials'
  if (allPaid) {
    const { data: report } = await sb.from('leak_reports').select('id').eq('job_id', job.id).maybeSingle()
    await sb.from('jobs').update({ status: tm && report ? 'report_sent' : 'paid', updated_at: now }).eq('id', job.id)
    if (tm && report) {
      await sb.from('leak_reports').update({ sent_at: now, sent_to: job.customer_email }).eq('job_id', job.id)
      await logActivity(job.id, division.id, 'System', `Report emailed to ${job.customer_email || 'the customer'} - automatic on payment`)
      await queueMessage(job, division, 'report')
    }
  } else if (jobDone && (others || []).length) {
    await logActivity(job.id, division.id, 'System', `${others.length} invoice${others.length === 1 ? '' : 's'} still outstanding on this job - report goes out when they are paid`)
  }
  if ((held || []).length) {
    const { data: people } = await sb.from('profiles').select('id, full_name').in('id', held.map((h) => h.profile_id))
    for (const h of held) await logActivity(job.id, division.id, 'System', `${people?.find((p) => p.id === h.profile_id)?.full_name || 'Engineer'}'s £${Number(h.total).toFixed(2)} for ${inv.visit_id ? 'this day' : 'this job'} released for the next pay run`)
  }
  return true
}
