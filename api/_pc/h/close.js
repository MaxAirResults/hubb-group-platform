import { admin, requireUser } from '../lib/supabaseAdmin.js'
import { mirrorJob } from '../lib/ghlMirror.js'
import { stagePatch } from '../../../src/pc/lib/pipeline.js'

// The Close stage, server side. Surveyors may act on their own jobs, staff on any.
//   touch   { jobId, channel, note, nextAt }      log a call/WhatsApp/visit and (optionally) the next action date
//   park    { jobId, nextAt }                      customer gave a later date
//   lost    { jobId, reason, note }                closed, with a reason (mirrors to GHL as Lost + tag lost:<reason>)
//   no_works{ jobId, note }                        paid report found nothing to do (GHL: Lost stage, status abandoned, tag no-works)
//   reopen  { jobId }                              back to quoted
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const { user, profile } = await requireUser(req.headers.authorization)
    const { action, jobId } = req.body || {}
    if (!jobId || !action) return res.status(400).json({ error: 'jobId and action are required' })
    const sb = admin()
    const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).single()
    if (!job) return res.status(404).json({ error: 'Job not found' })
    const staff = ['admin', 'owner', 'manager'].includes(profile?.role)
    if (!staff && job.assigned_surveyor_id !== user.id) return res.status(403).json({ error: 'Not your job' })
    const now = new Date().toISOString()
    const who = profile?.full_name || 'someone'

    if (action === 'touch') {
      const { channel = 'call', note, nextAt } = req.body
      const { error } = await sb.from('job_touches').insert({ job_id: jobId, user_id: user.id, channel, note: note || null, next_at: nextAt || null })
      if (error) return res.status(400).json({ error: error.message })
      if (nextAt === null) await sb.from('survey_jobs').update({ close_next_at: null }).eq('id', jobId)
      return res.status(200).json({ ok: true })
    }
    if (action === 'park') {
      const { nextAt } = req.body
      await sb.from('survey_jobs').update({ close_next_at: nextAt || null, updated_at: now }).eq('id', jobId)
      await sb.from('audit_log').insert({ job_id: jobId, user_id: user.id, action: 'parked', detail: nextAt ? `Parked until ${nextAt} by ${who}` : `Un-parked by ${who}` })
      return res.status(200).json({ ok: true })
    }
    if (action === 'lost' || action === 'no_works') {
      const { reason, note } = req.body
      const patch = { ...stagePatch(job, 'lost', note), close_outcome: action === 'lost' ? 'lost' : 'no_works', lost_reason: action === 'lost' ? (reason || 'other') : 'no_works', close_next_at: null }
      await sb.from('survey_jobs').update(patch).eq('id', jobId)
      await sb.from('audit_log').insert({ job_id: jobId, user_id: user.id, action: 'stage_changed', detail: action === 'lost' ? `Lost (${reason || 'other'})${note ? `: ${note}` : ''} by ${who}` : `No works needed${note ? `: ${note}` : ''} by ${who}` })
      const ghl = await mirrorJob({ ...job, ...patch })
      return res.status(200).json({ ok: true, ghl })
    }
    if (action === 'reopen') {
      const patch = { pipeline_stage: 'quote_sent', close_outcome: null, lost_reason: null, updated_at: now }
      await sb.from('survey_jobs').update(patch).eq('id', jobId)
      await sb.from('audit_log').insert({ job_id: jobId, user_id: user.id, action: 'stage_changed', detail: `Reopened by ${who}` })
      const ghl = await mirrorJob({ ...job, ...patch })
      return res.status(200).json({ ok: true, ghl })
    }
    return res.status(400).json({ error: `Unknown action ${action}` })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
