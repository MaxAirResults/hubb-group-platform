import { admin } from '../supabaseAdmin.js'
import { imageSize } from './common.js'
import { generateLeakReportPdf } from './leakReport.js'
import { generatePayStatementPdf } from './payStatement.js'
import { generateInvoicePdf } from './invoice.js'
import { generateTimesheetPdf } from './timesheet.js'
import { timesheetData } from '../timesheet.js'

const BUCKET = 'hubb-files'

async function download(sb, path) {
  const { data, error } = await sb.storage.from(BUCKET).download(path)
  if (error || !data) return null
  const buf = Buffer.from(await data.arrayBuffer())
  const mime = buf[0] === 0x89 ? 'image/png' : 'image/jpeg'
  return { data: `data:${mime};base64,${buf.toString('base64')}`, ...imageSize(buf) }
}

// The customer's invoice PDF (by invoice id, or the latest non-draft on a job).
export async function buildInvoicePdf({ invoice_id, job_id, number }) {
  const sb = admin()
  let q = sb.from('invoices').select('*').neq('status', 'draft')
  if (invoice_id) q = q.eq('id', invoice_id); else if (number) q = q.eq('number', number); else q = q.eq('job_id', job_id).order('raised_at', { ascending: false }).limit(1)
  const { data: invoice } = await q.maybeSingle()
  if (!invoice) throw Object.assign(new Error('Invoice not found'), { status: 404 })
  const [{ data: job }, { data: division }, { data: visits }] = await Promise.all([
    sb.from('jobs').select('*').eq('id', invoice.job_id).single(),
    sb.from('divisions').select('*').eq('id', invoice.division_id).single(),
    sb.from('visits').select('*').eq('job_id', invoice.job_id).order('day_no'),
  ])
  const base = process.env.PUBLIC_APP_URL || 'https://hubb-group-platform.vercel.app'
  const payUrl = invoice.payment_link ? `${base}${invoice.payment_link}` : null
  const doc = generateInvoicePdf({ division, job, invoice, visits: visits || [], payUrl })
  return { bytes: Buffer.from(doc.output('arraybuffer')), filename: `${invoice.number} - ${division.legal_entity}.pdf`, invoice, job }
}

// Build (and store) the customer's report PDF for a job. Returns the bytes.
export async function buildReportPdf(jobId) {
  const sb = admin()
  const [{ data: job }, { data: report }] = await Promise.all([
    sb.from('jobs').select('*').eq('id', jobId).single(),
    sb.from('leak_reports').select('*').eq('job_id', jobId).maybeSingle(),
  ])
  if (!job) throw Object.assign(new Error('Job not found'), { status: 404 })
  if (!report?.submitted_at) throw Object.assign(new Error('No report filed for this job yet'), { status: 409 })
  const [{ data: division }, { data: eng }, { data: photoRows }] = await Promise.all([
    sb.from('divisions').select('*').eq('id', job.division_id).single(),
    sb.from('profiles').select('full_name').eq('id', report.submitted_by || job.assigned_to).maybeSingle(),
    sb.from('report_photos').select('*').eq('job_id', jobId).order('sort').order('uploaded_at'),
  ])
  const photos = []
  for (const p of photoRows || []) {
    if (p.step === 'receipts' || p.step === 'card_receipt') continue
    const img = await download(sb, p.path); if (img) photos.push({ step: p.step, caption: p.caption, ...img })
  }
  const signature = report.engineer_signature_path ? await download(sb, report.engineer_signature_path) : null
  const doc = generateLeakReportPdf({ job, report, division, engineer: eng?.full_name, photos, signature })
  const bytes = Buffer.from(doc.output('arraybuffer'))
  const path = `${job.division_id}/${job.id}/report.pdf`
  await sb.storage.from(BUCKET).upload(path, bytes, { upsert: true, contentType: 'application/pdf' })
  await sb.from('leak_reports').update({ pdf_path: path }).eq('job_id', jobId)
  return { bytes, filename: `${job.job_number} Leak Detection Report.pdf`, job }
}

export async function buildPayStatementPdf(division_id, profile_id, month) {
  const sb = admin()
  const end = new Date(new Date(`${month}T00:00:00`).getFullYear(), new Date(`${month}T00:00:00`).getMonth() + 1, 0).toISOString().slice(0, 10)
  const [{ data: division }, { data: person }, { data: items }] = await Promise.all([
    sb.from('divisions').select('*').eq('id', division_id).single(),
    sb.from('profiles').select('id, full_name').eq('id', profile_id).single(),
    sb.from('pay_items').select('*, jobs(job_number, customer_name), visits(day_no)').eq('division_id', division_id).eq('profile_id', profile_id).gte('earned', month).lte('earned', end).order('earned'),
  ])
  const rules = { labour_share_pct: division.pay_labour_share_pct, gas_share_pct: division.pay_gas_share_pct, materials_reimburse_pct: division.pay_materials_reimburse_pct, materials_cap: division.pay_materials_cap }
  const d = new Date(`${month}T00:00:00`); const runDate = new Date(d.getFullYear(), d.getMonth() + 1, 16).toISOString().slice(0, 10)
  const jobDays = {}
  for (const p of items || []) if (p.visit_id) jobDays[p.job_id] = (jobDays[p.job_id] || 0) + 1
  const rows = (items || []).map((p) => ({ ...p, job_number: p.jobs?.job_number, customer_name: p.jobs?.customer_name, day_no: p.visits?.day_no, multi: jobDays[p.job_id] > 1 }))
  const doc = generatePayStatementPdf({ division, person, month, items: rows, rules, runDate })
  const label = new Date(`${month}T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  return { bytes: Buffer.from(doc.output('arraybuffer')), filename: `Pay statement - ${person.full_name} - ${label}.pdf` }
}

// One person's timesheet for a month (the hours, not the pay).
export async function buildTimesheetPdf(division_id, profile_id, month) {
  const data = await timesheetData(division_id, profile_id, month)
  const doc = generateTimesheetPdf(data)
  const label = new Date(`${month}T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  return { bytes: Buffer.from(doc.output('arraybuffer')), filename: `Timesheet - ${data.person.full_name} - ${label}.pdf` }
}
