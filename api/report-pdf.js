import { admin, requireUser } from './_lib/supabaseAdmin.js'
import { buildReportPdf } from './_lib/pdf/build.js'

export const maxDuration = 60

// GET /api/report-pdf?job=<id>  (Bearer user token; office of the division or
// the engineer on the job). Builds the PDF fresh each time so it always
// matches the filed report, and stores it alongside the job.
export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const jobId = req.query?.job
  if (!jobId) return res.status(400).json({ error: 'job is required' })
  const bySecret = process.env.CRON_SECRET && req.query?.secret === process.env.CRON_SECRET
  if (!bySecret) {
    let caller
    try { caller = await requireUser(req.headers.authorization || `Bearer ${req.query?.token || ''}`) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
    const { data: job } = await admin().from('jobs').select('division_id, assigned_to').eq('id', jobId).maybeSingle()
    if (!job) return res.status(404).json({ error: 'Job not found' })
    const staff = caller.profile?.is_group_owner || caller.memberships.some((m) => m.division_id === job.division_id && ['admin', 'manager'].includes(m.role))
    if (!staff && job.assigned_to !== caller.user.id) return res.status(403).json({ error: 'Not your job' })
  }
  try {
    const { bytes, filename } = await buildReportPdf(jobId)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `${req.query?.download ? 'attachment' : 'inline'}; filename="${filename}"`)
    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).send(bytes)
  } catch (e) {
    console.error('report-pdf', e)
    return res.status(e.status || 500).json({ error: e.message })
  }
}
