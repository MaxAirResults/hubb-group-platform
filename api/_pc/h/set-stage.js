import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { syncJobOpportunity } from '../lib/opportunity.js'
import { stagePatch, PIPELINE } from '../src/lib/pipeline.js'

// The one server-side place a job's pipeline stage is set. Writes the stage
// (with the right date stamps via stagePatch) AND mirrors it onto the HUBB
// INBOUND SURVEY pipeline in GHL, so manual stage changes from the office UI
// stay in step with the sales board. GHL is best-effort — a hiccup there never
// fails the stage change.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const profile = await requireStaff(req.headers.authorization)
    const { jobId, stage, note } = req.body || {}
    if (!jobId || !stage) return res.status(400).json({ error: 'jobId and stage are required' })
    if (!PIPELINE.some((s) => s.key === stage)) return res.status(400).json({ error: `Unknown stage "${stage}"` })

    const sb = admin()
    const { data: job, error } = await sb.from('survey_jobs').select('*').eq('id', jobId).single()
    if (error || !job) return res.status(404).json({ error: 'Job not found' })

    const patch = stagePatch(job, stage, note)
    await sb.from('survey_jobs').update(patch).eq('id', jobId)

    const ghl = await syncJobOpportunity({ ...job, ...patch }, stage)

    await sb.from('audit_log').insert({
      job_id: jobId, user_id: profile.id, action: 'stage_changed',
      detail: `Stage set to ${stage}${note ? ` (${note})` : ''}${ghl?.ok ? ' · GHL synced' : ghl?.skipped ? ` · GHL skipped: ${ghl.skipped}` : ''}`.slice(0, 200),
    })

    return res.status(200).json({ ok: true, patch, ghl })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
