import { ghl, ghlLocationId } from './ghl.js'

// David's free surveys live on the "Free Survey" pipeline in GHL. Keep the
// card in step with the quote: sent → Survey Done (if it isn't past it),
// accepted → Sold, declined → Not Sold. Best effort: a GHL hiccup never
// blocks the quote itself.
export const FREE_PIPELINE_ID = 'ibjVLLGABOBCN6hRWdzv'
export const FREE_STAGE = {
  surveyDone: '385ce79c-4ed3-41be-b1eb-f3e395aa0433',
  sold: '3f9166f6-dbae-46f0-8947-3af1db606f54',
  notSold: 'dfc4d2a7-5cef-4476-90ce-20e997046920',
}
const RANK = ['c03a00c7-7808-4686-899c-8b0978651dad', 'c61de019-d0a7-474c-a4ed-66f6c97da0e8', '80d2bf3d-b85b-4946-aa73-c9b764446e6a', '2806fd13-9839-4883-ad63-a611609ecb9c', '76140d7f-7fb1-41d4-89e3-7fe34115cec9', '6c211050-176f-4a31-9c27-feda96d4d05d', FREE_STAGE.surveyDone, FREE_STAGE.sold, FREE_STAGE.notSold]

export async function moveFreeSurveyCard(job, what, { value } = {}) {
  if (!job?.ghl_contact_id) return null
  const r = await ghl(`/opportunities/search?location_id=${ghlLocationId()}&contact_id=${job.ghl_contact_id}&pipeline_id=${FREE_PIPELINE_ID}`)
  const opp = (r?.opportunities || [])[0]
  if (!opp) return null
  const target = what === 'accepted' ? FREE_STAGE.sold : what === 'declined' ? FREE_STAGE.notSold : FREE_STAGE.surveyDone
  // never drag a card backwards (e.g. a re-sent quote on a Sold card)
  if (what === 'sent' && RANK.indexOf(opp.pipelineStageId) >= RANK.indexOf(target)) return opp.id
  const body = { pipelineStageId: target, status: what === 'accepted' ? 'won' : what === 'declined' ? 'lost' : 'open' }
  if (value != null) body.monetaryValue = Number(value) || 0
  await ghl(`/opportunities/${opp.id}`, { method: 'PUT', body })
  return opp.id
}
