import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { syncJobOpportunity } from '../lib/opportunity.js'
import { moveFreeSurveyCard } from '../lib/freeSurveyCard.js'
import { worksFromSurvey } from '../../_lib/worksFromSurvey.js'
import { stagePatch, PIPELINE } from '../../../src/pc/lib/pipeline.js'

// The one server-side place a job's pipeline stage is set. Writes the stage
// (with the right date stamps via stagePatch) AND mirrors it onto the HUBB
// INBOUND SURVEY pipeline in GHL, so manual stage changes from the office UI
// stay in step with the sales board. GHL is best-effort — a hiccup there never
// fails the stage change.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const profile = await requireStaff(req.headers.authorization)
    const { jobId, stage, note, reason } = req.body || {}
    if (!jobId || !stage) return res.status(400).json({ error: 'jobId and stage are required' })
    if (!PIPELINE.some((s) => s.key === stage)) return res.status(400).json({ error: `Unknown stage "${stage}"` })

    const sb = admin()
    const { data: job, error } = await sb.from('survey_jobs').select('*').eq('id', jobId).single()
    if (error || !job) return res.status(404).json({ error: 'Job not found' })

    const patch = stagePatch(job, stage, note)
    if (stage === 'lost') { patch.close_outcome = 'lost'; patch.lost_reason = reason || job.lost_reason || 'other'; patch.close_next_at = null }
    else if (stage === 'accepted') { patch.close_outcome = 'won'; patch.close_next_at = null }
    else if (['quote_sent', 'report_sent', 'surveyed', 'booked'].includes(stage)) { patch.close_outcome = null; patch.lost_reason = null }
    await sb.from('survey_jobs').update(patch).eq('id', jobId)

    // Free surveys live on their own GHL pipeline; paid ones on HUBB INBOUND SURVEY.
    let ghl = null
    if (job.survey_type === 'free') { try { const w = stage === 'accepted' || ['works_booked','works_in_progress','works_complete','paid'].includes(stage) ? 'accepted' : stage === 'lost' ? 'declined' : 'sent'; await moveFreeSurveyCard(job, w); ghl = { ok: true } } catch (e) { ghl = { skipped: e.message } } }
    else ghl = await syncJobOpportunity({ ...job, ...patch }, stage)
    // Won means a job on the works board. Pick the accepted quote, else the best one.
    let works = null
    if (stage === 'accepted') {
      const { data: qs } = await sb.from('quotes').select('id, customer_response, approved_at, total_inc_vat').eq('job_id', jobId)
      const q = (qs || []).sort((a, b) => (b.customer_response === 'accepted') - (a.customer_response === 'accepted') || (b.approved_at ? 1 : 0) - (a.approved_at ? 1 : 0) || (Number(b.total_inc_vat) || 0) - (Number(a.total_inc_vat) || 0))[0]
      if (q) { try { works = await worksFromSurvey(sb, jobId, q.id) } catch (e) { console.error('worksFromSurvey', e.message) } }
    }

    await sb.from('audit_log').insert({
      job_id: jobId, user_id: profile.id, action: 'stage_changed',
      detail: `Stage set to ${stage}${note ? ` (${note})` : ''}${ghl?.ok ? ' · GHL synced' : ghl?.skipped ? ` · GHL skipped: ${ghl.skipped}` : ''}`.slice(0, 200),
    })

    return res.status(200).json({ ok: true, patch, ghl, works })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
