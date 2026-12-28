import { admin, requireUser } from '../lib/supabaseAdmin.js'

// MY EARNINGS — a surveyor's own basic month-to-date figures.
// Deliberately simple: number of surveys + their value, and commission on jobs
// paid this month. Runs server-side (service role) because surveyors can't read
// quote lines directly; only ever returns the caller's own numbers.
const SURVEY_FEE = 150
const COMMISSION_RATE = 0.05
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

function worksValue(lines) {
  return round2(
    (lines || [])
      .filter((l) => !l.is_ibg)
      .reduce((s, l) => s + round2((Number(l.quantity) || 0) * (Number(l.unit_price) || 0)), 0)
  )
}

export default async function handler(req, res) {
  let auth
  try {
    auth = await requireUser(req.headers.authorization)
  } catch (e) {
    return res.status(e.status || 401).json({ error: e.message })
  }
  const uid = auth.user.id
  const sb = admin()

  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const monthLabel = now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  try {
    const { data: jobs } = await sb
      .from('survey_jobs')
      .select('id, payment_received_at')
      .eq('assigned_surveyor_id', uid)
    const jobIds = (jobs || []).map((j) => j.id)

    // Surveys completed this month
    let surveys = 0
    if (jobIds.length) {
      const { data: sd } = await sb
        .from('survey_data')
        .select('job_id, completed_at')
        .in('job_id', jobIds)
        .gte('completed_at', monthStart)
      surveys = (sd || []).filter((s) => s.completed_at).length
    }

    // Commission on jobs paid this month
    const paidJobs = (jobs || []).filter((j) => j.payment_received_at && j.payment_received_at >= monthStart)
    let commissionBase = 0
    if (paidJobs.length) {
      const paidIds = paidJobs.map((j) => j.id)
      const { data: quotes } = await sb
        .from('quotes')
        .select('id, job_id, customer_response, sent_to_customer_at, approved_at, submitted_for_approval_at, created_at')
        .in('job_id', paidIds)
      const quoteIds = (quotes || []).map((q) => q.id)
      const { data: lines } = quoteIds.length
        ? await sb.from('quote_lines').select('quote_id, quantity, unit_price, is_ibg').in('quote_id', quoteIds)
        : { data: [] }
      const linesByQuote = {}
      for (const l of lines || []) (linesByQuote[l.quote_id] || (linesByQuote[l.quote_id] = [])).push(l)
      const rank = (q) => (q.sent_to_customer_at ? 4 : q.approved_at ? 3 : q.submitted_for_approval_at ? 2 : 1)
      const byJob = {}
      for (const q of quotes || []) (byJob[q.job_id] || (byJob[q.job_id] = [])).push(q)
      for (const qs of Object.values(byJob)) {
        const accepted = qs.filter((q) => q.customer_response === 'accepted')
        if (accepted.length) commissionBase += accepted.reduce((s, q) => s + worksValue(linesByQuote[q.id]), 0)
        else {
          const active = qs.slice().sort((a, b) => rank(b) - rank(a) || new Date(b.created_at) - new Date(a.created_at))[0]
          if (active) commissionBase += worksValue(linesByQuote[active.id])
        }
      }
    }

    const surveyPay = surveys * SURVEY_FEE
    const commission = round2(commissionBase * COMMISSION_RATE)
    return res.status(200).json({
      month: monthLabel,
      surveys,
      surveyPay,
      commission,
      total: round2(surveyPay + commission),
    })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}
