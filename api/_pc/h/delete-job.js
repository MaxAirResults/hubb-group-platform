import { admin, requireStaff } from '../lib/supabaseAdmin.js'

const BUCKET = 'survey-files'

// Permanently delete a job and everything attached to it. Office/manager only.
// A job has child rows (survey, photos, quote, lines, audit, notifications) and
// files in storage (photos + generated PDFs) — all removed here in FK-safe order
// so nothing is orphaned. Does NOT touch the GHL calendar appointment.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  let profile
  try {
    profile = await requireStaff(req.headers.authorization)
  } catch (e) {
    return res.status(e.status || 401).json({ error: e.message })
  }

  const jobId = req.body?.jobId
  if (!jobId) return res.status(400).json({ error: 'jobId required' })

  const sb = admin()
  try {
    const { data: job } = await sb
      .from('survey_jobs').select('id, job_number').eq('id', jobId).maybeSingle()
    if (!job) return res.status(404).json({ error: 'Job not found' })

    // 1. Storage — photos live at {jobId}/… and PDFs at {jobId}/documents/…
    const paths = []
    const { data: rootFiles } = await sb.storage.from(BUCKET).list(jobId, { limit: 1000 })
    for (const f of rootFiles || []) {
      if (f.id === null && !f.metadata) continue // folder placeholder
      paths.push(`${jobId}/${f.name}`)
    }
    const { data: docFiles } = await sb.storage.from(BUCKET).list(`${jobId}/documents`, { limit: 1000 })
    for (const f of docFiles || []) paths.push(`${jobId}/documents/${f.name}`)
    if (paths.length) await sb.storage.from(BUCKET).remove(paths)

    // 2. Child rows first (no cascade on these FKs), then the job itself.
    for (const t of ['notifications', 'audit_log', 'survey_photos', 'quote_lines', 'quotes', 'survey_data']) {
      const { error } = await sb.from(t).delete().eq('job_id', jobId)
      if (error) throw new Error(`${t}: ${error.message}`)
    }
    const { error: jErr } = await sb.from('survey_jobs').delete().eq('id', jobId)
    if (jErr) throw jErr

    console.log('JOB_DELETED', job.job_number, 'by', profile.full_name, `(${paths.length} files)`)
    return res.status(200).json({ ok: true, jobNumber: job.job_number, filesRemoved: paths.length })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}
