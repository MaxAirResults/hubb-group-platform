// Kept for the callers in send-quote and set-stage. Free survey cards are now
// moved by ghlMirror like every other job: sent → quoted, accepted → won,
// declined → lost. A re-sent quote never drags a Won card backwards.
import { mirrorJob, laterStage } from './ghlMirror.js'
export { FREE_PIPELINE_ID, FREE_STAGE } from './ghlConfig.js'
export async function moveFreeSurveyCard(job, what, { value } = {}) {
  const stage = what === 'accepted' ? 'accepted' : what === 'declined' ? 'lost' : 'quote_sent'
  const r = await mirrorJob({ ...job, pipeline_stage: what === 'declined' ? 'lost' : laterStage(job.pipeline_stage, stage) }, { value })
  return r.cardId || null
}
