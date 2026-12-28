// One job = one opportunity on the HUBB INBOUND SURVEY pipeline.
// The app is the source of truth; this mirrors a job's current stage onto GHL.
// Safe to call often: it upserts by the stored ghl_opportunity_id, so the same
// card just moves stage rather than duplicating. Never throws into callers —
// a GHL outage must not break job creation, booking or stage changes.
import { admin } from './supabaseAdmin.js'
import { upsertOpportunity, findOrCreateContact } from './ghl.js'
import { SURVEY_PIPELINE_ID, SURVEY_STAGE, APP_STAGE_TO_SURVEY } from './ghlConfig.js'

// Resolve a requested stage to a GHL survey-stage id. Accepts either a direct
// SURVEY_STAGE key (e.g. 'newLead') or an app pipeline_stage key (e.g. 'booked').
function stageId(stageKey) {
  if (!stageKey) return SURVEY_STAGE.newLead
  if (SURVEY_STAGE[stageKey]) return SURVEY_STAGE[stageKey]
  const mapped = APP_STAGE_TO_SURVEY[stageKey]
  return mapped ? SURVEY_STAGE[mapped] : SURVEY_STAGE.newLead
}

function oppStatus(stageKey) {
  if (stageKey === 'jobWon' || APP_STAGE_TO_SURVEY[stageKey] === 'jobWon') return 'won'
  if (stageKey === 'jobLost' || stageKey === 'lost') return 'lost'
  return 'open'
}

// Mirror a job onto the survey pipeline at `stageKey`. Returns { ok, id } or
// { skipped } (e.g. no contact and none could be created). Updates the job row
// with the opportunity id when one is created.
export async function syncJobOpportunity(job, stageKey, { monetaryValue } = {}) {
  try {
    const sb = admin()
    let contactId = job.ghl_contact_id
    if (!contactId) {
      if (!job.customer_email && !job.customer_phone) return { skipped: 'no contact' }
      const [firstName, ...rest] = String(job.customer_name || '').trim().split(/\s+/)
      contactId = await findOrCreateContact({ phone: job.customer_phone || undefined, email: job.customer_email || undefined, firstName, lastName: rest.join(' ') || undefined })
      if (contactId) await sb.from('survey_jobs').update({ ghl_contact_id: contactId }).eq('id', job.id)
    }
    if (!contactId) return { skipped: 'no contact' }

    const opp = await upsertOpportunity({
      id: job.ghl_opportunity_id || undefined,
      contactId,
      pipelineId: SURVEY_PIPELINE_ID,
      pipelineStageId: stageId(stageKey),
      name: `${job.customer_name} — ${job.job_number}`,
      status: oppStatus(stageKey),
      ...(monetaryValue != null ? { monetaryValue: Number(monetaryValue) || 0 } : {}),
    })
    if (opp?.id && opp.id !== job.ghl_opportunity_id) {
      await sb.from('survey_jobs').update({ ghl_opportunity_id: opp.id }).eq('id', job.id)
    }
    return { ok: true, id: opp?.id }
  } catch (e) {
    return { skipped: e.message }
  }
}
