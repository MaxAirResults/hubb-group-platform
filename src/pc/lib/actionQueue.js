// The "Brain" — v1 action engine.
// Looks at every live job's pipeline stage + timing and works out the single
// most relevant next step, so the office never has to remember who needs
// chasing. Each item is either an AI-drafted customer email (reviewed and sent
// by a human), a one-tap transactional action (report-ready + Stripe link), or
// an internal task reminder. Pure function of the admin context — no network.
//
// Every customer-facing send stays human-in-the-loop by design: the engine only
// ever proposes. Nothing here sends anything.

import { pipelineStage, PIPELINE_LABEL } from './pipeline.js'

const DAY = 86400000
const daysSince = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / DAY) : null)

// mode: 'ai' = Claude drafts an editable email to review + send
//       'endpoint' = one tap runs an existing action (creates link + sends)
//       'task' = internal reminder, opens the job (no customer email)
export const ACTION_KINDS = {
  reply: {
    mode: 'ai',
    label: 'Customer replied — draft a response',
    cta: 'Review & reply',
    base: 95,
    suggest: [],
  },
  report_ready: {
    mode: 'endpoint',
    endpoint: '/api/pc/request-report-payment',
    label: 'Survey done — send report-ready + payment request',
    cta: 'Send report-ready email',
    base: 72,
  },
  chase_report_payment: {
    mode: 'ai',
    label: 'Survey fee unpaid — chase for payment',
    cta: 'Draft chaser',
    base: 62,
    suggest: [],
  },
  send_report: {
    mode: 'ai',
    label: 'Fee paid — send the survey report',
    cta: 'Draft report email',
    base: 78,
    suggest: ['report'],
  },
  report_followup: {
    mode: 'ai',
    label: 'Report delivered — follow up / offer a quote',
    cta: 'Draft follow-up',
    base: 34,
    suggest: [],
  },
  prepare_quote: {
    mode: 'task',
    label: 'Customer requested a quote — prepare it',
    cta: 'Open job',
    base: 70,
  },
  quote_followup: {
    mode: 'ai',
    label: 'Quote sent — follow up (no response yet)',
    cta: 'Draft follow-up',
    base: 56,
    suggest: [],
  },
  post_acceptance: {
    mode: 'ai',
    label: 'Quote accepted — arrange the works',
    cta: 'Draft booking email',
    base: 66,
    suggest: [],
  },
  works_payment: {
    mode: 'ai',
    label: 'Works complete — request payment',
    cta: 'Draft invoice email',
    base: 74,
    suggest: [],
  },
  review_request: {
    mode: 'ai',
    label: 'Paid — ask for a review',
    cta: 'Draft review request',
    base: 24,
    suggest: [],
  },
}

// Work out the single next action for one job (or null). First match wins.
function actionForJob(job, quote) {
  const stage = pipelineStage(job)
  const has = (v) => v !== null && v !== undefined && v !== ''

  switch (stage) {
    case 'surveyed': {
      if (!has(job.report_payment_requested_at)) {
        return { kind: 'report_ready', since: job.survey_date || job.updated_at }
      }
      const age = daysSince(job.report_payment_requested_at)
      if (!has(job.survey_fee_paid_at) && age !== null && age >= 3) {
        return { kind: 'chase_report_payment', since: job.report_payment_requested_at }
      }
      return null
    }
    case 'survey_paid':
      return { kind: 'send_report', since: job.survey_fee_paid_at || job.updated_at }

    case 'report_sent': {
      const age = daysSince(job.survey_fee_paid_at || job.updated_at)
      if (age !== null && age >= 5) return { kind: 'report_followup', since: job.survey_fee_paid_at || job.updated_at }
      return null
    }

    case 'quote_requested':
      return { kind: 'prepare_quote', since: job.updated_at }

    case 'quote_sent': {
      const resp = quote?.customer_response
      if (resp === 'accepted' || resp === 'declined') return null
      const age = daysSince(quote?.sent_to_customer_at || job.updated_at)
      if (age !== null && age >= 5) return { kind: 'quote_followup', since: quote?.sent_to_customer_at || job.updated_at }
      return null
    }

    case 'accepted':
      return { kind: 'post_acceptance', since: quote?.customer_responded_at || job.updated_at }

    case 'works_complete': {
      if (!has(job.payment_received_at)) {
        return { kind: 'works_payment', since: job.practical_completion_date || job.updated_at }
      }
      return null
    }

    case 'paid': {
      const age = daysSince(job.payment_received_at)
      if (age !== null && age >= 2 && age <= 45) return { kind: 'review_request', since: job.payment_received_at }
      return null
    }

    default:
      return null
  }
}

// Build the prioritised queue. ctx = { jobs, quotesByJob }. hidden = map of
// "jobId:kind" -> ISO expiry (snooze) used to filter dismissed/snoozed items.
export function computeActions({ jobs = [], quotesByJob = {} } = {}, hidden = {}) {
  const now = Date.now()
  const items = []
  for (const job of jobs) {
    if (job.status === 'cancelled') continue
    const quote = quotesByJob[job.id]
    const hit = actionForJob(job, quote)
    if (!hit) continue

    const meta = ACTION_KINDS[hit.kind]
    if (!meta) continue

    const hideKey = `${job.id}:${hit.kind}`
    const until = hidden[hideKey]
    if (until && new Date(until).getTime() > now) continue

    const ageDays = daysSince(hit.since)
    const urgency = meta.base + Math.min(ageDays ?? 0, 30)

    items.push({
      id: hideKey,
      jobId: job.id,
      job,
      quote,
      kind: hit.kind,
      mode: meta.mode,
      label: meta.label,
      cta: meta.cta,
      endpoint: meta.endpoint,
      suggest: meta.suggest || [],
      stageLabel: PIPELINE_LABEL[pipelineStage(job)] || pipelineStage(job),
      ageDays,
      urgency,
      needsEmail: meta.mode !== 'task' && !job.customer_email,
    })
  }
  items.sort((a, b) => b.urgency - a.urgency)
  return items
}

// ── dismiss / snooze persistence (per-device for v1; move to a shared table
// when the office team grows so it stays the single source of truth) ──────────
const LS_KEY = 'hubb.actionQueue.hidden'
const FAR = '2999-01-01T00:00:00.000Z'

export function loadHidden() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') } catch { return {} }
}
export function hideAction(id, days) {
  const map = loadHidden()
  map[id] = days ? new Date(Date.now() + days * DAY).toISOString() : FAR
  try { localStorage.setItem(LS_KEY, JSON.stringify(map)) } catch { /* ignore */ }
  return map
}
