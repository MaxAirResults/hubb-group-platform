import { requireStaff } from '../lib/supabaseAdmin.js'
import { requestSurveyPayment } from '../lib/surveyPayment.js'
import { admin } from '../lib/supabaseAdmin.js'

export const maxDuration = 30

// Survey complete → "your report is ready, pay to receive it". Sends the per-job
// payment link by WhatsApp (via the GHL report_ready_payment template workflow)
// with email fallback, and raises the Xero invoice. On payment, api/stripe-webhook
// releases the report automatically. Core logic lives in _lib/surveyPayment.js so
// the WhatsApp agent can trigger the exact same flow.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try { await requireStaff(req.headers.authorization) }
  catch (e) { return res.status(e.status || 401).json({ error: e.message }) }

  const { jobId, fee_ex_vat, fee_note } = req.body || {}
  if (jobId && fee_ex_vat !== undefined) {
    const sb = admin()
    const { data: cur } = await sb.from('survey_jobs').select('survey_fee_ex_vat, survey_fee_link').eq('id', jobId).maybeSingle()
    const next = fee_ex_vat === null || fee_ex_vat === '' ? null : Number(fee_ex_vat)
    const changed = (cur?.survey_fee_ex_vat ?? null) !== next
    await sb.from('survey_jobs').update({ survey_fee_ex_vat: next, survey_fee_note: fee_note || null, ...(changed && cur?.survey_fee_link ? { survey_fee_link: null, survey_fee_plink_id: null } : {}) }).eq('id', jobId)
  }
  if (!jobId) return res.status(400).json({ error: 'jobId required' })

  try {
    const r = await requestSurveyPayment(jobId)
    return res.status(200).json({ ok: true, link: r.link, channel: r.channel })
  } catch (e) {
    const code = /not been generated|No email|No email or WhatsApp/.test(e.message) ? 409 : /not configured/.test(e.message) ? 503 : 500
    return res.status(code).json({ error: e.message })
  }
}
