// One place that keeps GHL in step with the app.
// The app is the source of truth for every survey job. This moves the job's
// card on the right pipeline (Free Survey or Paid Survey), sets the owner,
// the value and the contact's tags. It never creates a second card for a job:
// it reuses the stored card id, or finds the card by contact first.
// It only writes when something is different, so GHL stage-change automations
// fire once, when the stage really changes.
import { admin } from './supabaseAdmin.js'
import { ghl, ghlLocationId, findOrCreateContact, upsertOpportunity } from './ghl.js'
import { PIPELINES, GHL_TAGS } from './ghlConfig.js'
import { ghlUserIdForProfile } from './ghlUsers.js'

// App pipeline_stage → the shared five stages every GHL pipeline uses.
const SHARED = {
  booked: 'booked',
  surveyed: 'surveyed', survey_paid: 'surveyed', quote_requested: 'surveyed',
  report_sent: 'quoted', quote_sent: 'quoted',
  accepted: 'won', works_booked: 'won', works_in_progress: 'won', works_complete: 'won', paid: 'won',
  lost: 'lost',
}
const ORDER = ['new', 'booked', 'surveyed', 'quoted', 'won', 'lost']
export const sharedStage = (pipeline_stage) => SHARED[pipeline_stage] || 'new'
// The later of two app stages (so a re-sent quote never drags a Won card back).
export function laterStage(a, b) {
  const ra = ORDER.indexOf(sharedStage(a)), rb = ORDER.indexOf(sharedStage(b))
  if (sharedStage(a) === 'lost') return a
  return rb > ra ? b : a
}

// Tags the app owns. Everything else on the contact is left alone.
function wantedTags(job, shared) {
  const tags = new Set([job.survey_type === 'free' ? GHL_TAGS.free : GHL_TAGS.paid])
  if (ORDER.indexOf(shared) >= ORDER.indexOf('surveyed') && shared !== 'lost') tags.add(GHL_TAGS.surveyed)
  if (ORDER.indexOf(shared) >= ORDER.indexOf('quoted') && shared !== 'lost') tags.add(GHL_TAGS.quoted)
  if (shared === 'won') tags.add(GHL_TAGS.customer)
  if (['works_complete', 'paid'].includes(job.pipeline_stage)) tags.add(GHL_TAGS.worksComplete)
  if (shared === 'lost') { tags.add(job.close_outcome === 'no_works' ? 'no-works' : GHL_TAGS.lost); if (job.lost_reason && job.close_outcome !== 'no_works') tags.add(`lost:${job.lost_reason}`) }
  if (['homeowner', 'landlord', 'tenant'].includes(job.customer_type)) tags.add(job.customer_type)
  return tags
}
function sourceTag(source) {
  const s = String(source || '').toLowerCase()
  if (!s) return null
  if (s.includes('meta') || s.includes('facebook')) return 'source:meta'
  if (s.includes('google')) return 'source:google'
  if (s.includes('form') || s.includes('landing')) return 'source:form'
  return null
}

const ghlUserIdFor = ghlUserIdForProfile

async function latestQuoteValue(jobId) {
  const { data } = await admin().from('quotes').select('total_inc_vat, sent_to_customer_at, created_at').eq('job_id', jobId).order('created_at', { ascending: false }).limit(5)
  const q = (data || []).find((x) => x.sent_to_customer_at) || (data || [])[0]
  return q?.total_inc_vat != null ? Number(q.total_inc_vat) : null
}

async function findCard(job, pipeline) {
  if (job.ghl_opportunity_id) {
    try { const d = await ghl(`/opportunities/${job.ghl_opportunity_id}`); if (d?.opportunity?.pipelineId === pipeline.id) return d.opportunity } catch { /* gone or wrong pipeline: search */ }
  }
  if (!job.ghl_contact_id) return null
  const r = await ghl(`/opportunities/search?location_id=${ghlLocationId()}&contact_id=${job.ghl_contact_id}&pipeline_id=${pipeline.id}`)
  const opps = r?.opportunities || []
  if (!opps.length) return null
  // Prefer the open card, then the most recently updated
  opps.sort((a, b) => (a.status === 'open' ? -1 : 1) - (b.status === 'open' ? -1 : 1) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
  return opps[0]
}

// Mirror one job. opts: { value, dry, create } — create=false means never
// make a new card (the backfill only moves cards that already exist).
export async function mirrorJob(job, { value, dry = false, create = true } = {}) {
  const out = { job: job.job_number, customer: job.customer_name, changes: [] }
  try {
    if (!job?.id) return { ...out, skipped: 'no job' }
    const sb = admin()
    const pipeline = job.survey_type === 'free' ? PIPELINES.free : PIPELINES.paid
    const shared = sharedStage(job.pipeline_stage)
    const targetStage = pipeline.stages[shared] || pipeline.stages.surveyed
    const targetStatus = shared === 'won' ? 'won' : shared === 'lost' ? (job.close_outcome === 'no_works' ? 'abandoned' : 'lost') : 'open'
    out.pipeline = pipeline.name; out.to = shared

    let contactId = job.ghl_contact_id
    if (!contactId && create && !dry) {
      if (!job.customer_email && !job.customer_phone) return { ...out, skipped: 'no contact details' }
      const [firstName, ...rest] = String(job.customer_name || '').trim().split(/\s+/)
      contactId = await findOrCreateContact({ phone: job.customer_phone || undefined, email: job.customer_email || undefined, firstName, lastName: rest.join(' ') || undefined })
      if (contactId) await sb.from('survey_jobs').update({ ghl_contact_id: contactId }).eq('id', job.id)
    }
    if (!contactId) return { ...out, skipped: 'no GHL contact' }

    const card = await findCard({ ...job, ghl_contact_id: contactId }, pipeline)
    if (!card && !create) return { ...out, skipped: 'no card in GHL' }
    const money = value != null ? Number(value) || 0 : await latestQuoteValue(job.id)
    const owner = (await ghlUserIdFor(job.assigned_surveyor_id)) || (job.survey_type === 'free' ? pipeline.defaultOwner : null)

    // A card GHL already has at Won or Lost is never pulled back to an earlier
    // stage by the app (the office may have closed it in GHL first). Only an
    // explicit app 'lost' or 'won' can change it. Report it so someone looks.
    const cardShared = card ? Object.entries(pipeline.stages).find(([, id]) => id && id === card.pipelineStageId)?.[0] : null
    if (card && ['won', 'lost'].includes(cardShared) && !['won', 'lost'].includes(shared)) return { ...out, from: pipeline.stageName(card.pipelineStageId), skipped: `GHL card is ${cardShared}, app says ${shared} - check which is right`, cardId: card.id }
    const body = {}
    if (!card || card.pipelineStageId !== targetStage) { body.pipelineStageId = targetStage; out.changes.push(`stage → ${shared}`); out.from = card ? pipeline.stageName(card.pipelineStageId) : 'new card' }
    if (!card || card.status !== targetStatus) { body.status = targetStatus; if (card) out.changes.push(`status → ${targetStatus}`) }
    if (money != null && Number(card?.monetaryValue || 0) !== money) { body.monetaryValue = money; out.changes.push(`value → £${money}`) }
    if (owner && card?.assignedTo !== owner) { body.assignedTo = owner; out.changes.push('owner set') }

    // Tags: add what the app wants, drop 'lost' if the job came back to life
    const have = new Set((card?.contact?.tags || []).map((t) => String(t).toLowerCase()))
    if (!card?.contact?.tags) { try { const c = await ghl(`/contacts/${contactId}`); (c?.contact?.tags || []).forEach((t) => have.add(String(t).toLowerCase())) } catch { /* ignore */ } }
    const want = wantedTags(job, shared)
    const src = sourceTag(card?.source); if (src && ![...have].some((t) => t.startsWith('source:'))) want.add(src)
    const addTags = [...want].filter((t) => !have.has(t))
    const removeTags = shared !== 'lost' && have.has(GHL_TAGS.lost) ? [GHL_TAGS.lost] : []
    if (addTags.length) out.changes.push(`tags + ${addTags.join(', ')}`)
    if (removeTags.length) out.changes.push(`tags - ${removeTags.join(', ')}`)

    if (dry) return { ...out, dry: true, cardId: card?.id || null }
    let id = card?.id
    if (!card) {
      const made = await upsertOpportunity({ contactId, pipelineId: pipeline.id, pipelineStageId: targetStage, status: targetStatus, name: `${job.customer_name} — ${job.job_number}`, ...(money != null ? { monetaryValue: money } : {}), ...(owner ? { assignedTo: owner } : {}) })
      id = made?.id
    } else if (Object.keys(body).length) {
      await upsertOpportunity({ id, ...body })
    }
    if (id && id !== job.ghl_opportunity_id) await sb.from('survey_jobs').update({ ghl_opportunity_id: id }).eq('id', job.id)
    if (addTags.length) await ghl(`/contacts/${contactId}/tags`, { method: 'POST', body: { tags: addTags } })
    if (removeTags.length) { try { await ghl(`/contacts/${contactId}/tags`, { method: 'DELETE', body: { tags: removeTags } }) } catch { /* ignore */ } }
    if (out.changes.length) await sb.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'ghl_mirror', detail: `GHL card updated: ${out.changes.join('; ')}` })
    return { ...out, ok: true, cardId: id }
  } catch (e) {
    return { ...out, skipped: e.message }
  }
}

// Mirror every job touched since `since` (ISO) — or all jobs. Used by the
// hourly reconciler (recent) and the one-off backfill (all, dry first).
export async function mirrorRecent({ since, dry = false, create = false, limit = 500 } = {}) {
  let q = admin().from('survey_jobs').select('*').order('updated_at', { ascending: false }).limit(limit)
  if (since) q = q.gte('updated_at', since)
  const { data: jobs } = await q
  const results = []
  for (const job of jobs || []) {
    results.push(await mirrorJob(job, { dry, create }))
    await new Promise((r) => setTimeout(r, 150)) // stay well under GHL's burst limit
  }
  return results
}
