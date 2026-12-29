// Agent-side quote editing: revise an existing quote (remove/adjust lines),
// re-base the 10% Insurance-Backed Guarantee to the new works subtotal, keep the
// survey-fee credit, recompute totals, and regenerate the customer PDF — exactly
// as the quote builder does, but server-side so the WhatsApp agent can do it.
import { admin } from './supabaseAdmin.js'
import { computeTotals, lineTotal } from '../../../src/pc/lib/money.js'
import { generateQuotePdf } from '../../../src/pc/lib/pdf/quotePdf.js'

const BUCKET = 'survey-files'

async function loadQuoteBundle(jobId) {
  const sb = admin()
  const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).maybeSingle()
  if (!job) throw new Error('Job not found')
  const { data: quotes } = await sb.from('quotes').select('*').eq('job_id', jobId).order('created_at', { ascending: false })
  const quote = quotes?.[0]
  if (!quote) throw new Error('This job does not have a quote yet')
  const { data: lines } = await sb.from('quote_lines').select('*').eq('quote_id', quote.id).order('sort_order', { ascending: true })
  return { sb, job, quote, lines: lines || [] }
}

// Works subtotal = everything except the IBG and the survey-fee credit lines.
function worksSubtotal(lines) {
  return lines.filter((l) => !l.is_ibg && !l.is_survey_credit).reduce((s, l) => s + lineTotal(l), 0)
}

async function regenerateQuotePdf(sb, job, quote, lines) {
  let surveyorName = ''
  if (job.assigned_surveyor_id) {
    const { data: p } = await sb.from('pc_profiles').select('full_name').eq('id', job.assigned_surveyor_id).maybeSingle()
    surveyorName = p?.full_name || ''
  }
  const { data: survey } = await sb.from('survey_data').select('*').eq('job_id', job.id).maybeSingle()
  const doc = generateQuotePdf({ job, survey: survey || {}, quote, lines, surveyorName })
  const buf = Buffer.from(doc.output('arraybuffer'))
  const { error } = await sb.storage.from(BUCKET).upload(`${job.id}/documents/quote-${quote.quote_number}.pdf`, buf, { upsert: true, contentType: 'application/pdf' })
  if (error) throw new Error(`Could not save the revised quote PDF: ${error.message}`)
}

const fmt = (n) => `£${(Number(n) || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Preview or apply a revision. `remove` = list of description fragments to drop
// (case-insensitive, e.g. ["painting", "decorat"]). Returns a summary either way;
// with preview=true nothing is written.
export async function reviseQuote({ jobId, remove = [], preview = false }) {
  const { sb, job, quote, lines } = await loadQuoteBundle(jobId)
  const terms = (remove || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean)
  if (!terms.length) throw new Error('Tell me which line(s) to remove.')

  const toRemove = lines.filter((l) => terms.some((t) => (l.description || '').toLowerCase().includes(t)))
  if (!toRemove.length) {
    return { changed: false, quoteNumber: quote.quote_number, message: `Nothing matched ${terms.join(', ')}. The quote lines are: ${lines.map((l) => l.description).join('; ')}.` }
  }

  const removeIds = new Set(toRemove.map((l) => l.id))
  let remaining = lines.filter((l) => !removeIds.has(l.id))

  // Re-base the IBG line to 10% of the new works subtotal.
  const ibg = remaining.find((l) => l.is_ibg)
  const newIbg = Math.round(worksSubtotal(remaining) * 0.1 * 100) / 100
  if (ibg) remaining = remaining.map((l) => (l.is_ibg ? { ...l, quantity: 1, unit_price: newIbg } : l))

  const totals = computeTotals(remaining, quote.vat_rate)
  const summary = {
    changed: true,
    quoteNumber: quote.quote_number,
    removed: toRemove.map((l) => l.description),
    ibgRebasedTo: ibg ? newIbg : null,
    newTotalIncVat: totals.total_inc_vat,
    lines: remaining.map((l) => `${l.description}: ${fmt(lineTotal(l))}`),
  }
  if (preview) return { ...summary, preview: true }

  // Apply: delete removed lines, update IBG, save header totals, regenerate PDF.
  await sb.from('quote_lines').delete().in('id', [...removeIds])
  if (ibg) await sb.from('quote_lines').update({ unit_price: newIbg, quantity: 1 }).eq('id', ibg.id)
  await sb.from('quotes').update(totals).eq('id', quote.id)
  await regenerateQuotePdf(sb, job, { ...quote, ...totals }, remaining)
  await sb.from('audit_log').insert({ job_id: jobId, user_id: null, action: 'quote_revised', detail: `Quote ${quote.quote_number} revised: removed ${summary.removed.join(', ')}; new total ${fmt(totals.total_inc_vat)}` })
  return summary
}
