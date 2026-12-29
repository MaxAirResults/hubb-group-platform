// Kept for the many callers: mirrors a job onto its GHL pipeline via ghlMirror.
// stageKey may be an app pipeline_stage ('booked') or an old SURVEY_STAGE key ('newLead').
import { mirrorJob, laterStage } from './ghlMirror.js'
const OLD = { newLead: null, surveyBooked: 'booked', surveyComplete: 'surveyed', quoteReportSent: 'quote_sent', jobWon: 'accepted', jobLost: 'lost' }
export async function syncJobOpportunity(job, stageKey, { monetaryValue } = {}) {
  const stage = stageKey in OLD ? OLD[stageKey] : stageKey
  const r = await mirrorJob({ ...job, pipeline_stage: laterStage(job.pipeline_stage, stage) }, { value: monetaryValue })
  return r.ok ? { ok: true, id: r.cardId } : { skipped: r.skipped || 'nothing to do' }
}
