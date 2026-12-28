// Customer pipeline — the single source of truth for where a job is at.
// Survey-first flow: survey → send report → quote only on request → works → paid.
// The office sets the stage from one dropdown (survey_jobs.pipeline_stage). Until
// it's ever set, an initial stage is derived from the quote-workflow status.
// Setting a stage also stamps the matching date so the guarantee module + the
// surveyor's commission (which triggers on the works "Paid") stay in sync.

export const PIPELINE = [
  { key: 'booked', label: 'Booked', color: '#3b82f6' },
  { key: 'surveyed', label: 'Surveyed', color: '#8b5cf6' },
  { key: 'survey_paid', label: 'Survey paid – send report', color: '#14b8a6' },
  { key: 'report_sent', label: 'Report sent', color: '#06b6d4' },
  { key: 'quote_requested', label: 'Quote requested', color: '#eab308' },
  { key: 'quote_sent', label: 'Quote sent', color: '#f59e0b' },
  { key: 'accepted', label: 'Accepted', color: '#22c55e' },
  { key: 'works_booked', label: 'Works booked', color: '#0ea5e9' },
  { key: 'works_in_progress', label: 'Works in progress', color: '#f5c518' },
  { key: 'works_complete', label: 'Works complete', color: '#a855f7' },
  { key: 'paid', label: 'Paid (works)', color: '#15803d' },
  { key: 'lost', label: 'Declined / Lost', color: '#ef4444' },
]

export const PIPELINE_LABEL = Object.fromEntries(PIPELINE.map((s) => [s.key, s.label]))
export const PIPELINE_COLOR = Object.fromEntries(PIPELINE.map((s) => [s.key, s.color]))

// The DB patch to move a job to a stage. Stamps the matching date where relevant.
// Only the works "Paid" stage stamps payment_received_at (the commission trigger);
// the earlier "Survey paid – send report" is the survey fee and does NOT.
export function stagePatch(job, key, note) {
  const now = new Date().toISOString()
  const patch = { pipeline_stage: key, updated_at: now }
  if (key === 'paid') patch.payment_received_at = job.payment_received_at || now
  if (key === 'works_complete') patch.practical_completion_date = job.practical_completion_date || now.slice(0, 10)
  if (key === 'works_booked' && !job.works_booked_date) patch.works_booked_date = now.slice(0, 10)
  if (key === 'lost' && note !== undefined) patch.pipeline_note = note || null
  return patch
}

// Compute a job's current stage — explicit pipeline_stage wins, else derive a
// sensible starting point from the quote-workflow status.
export function pipelineStage(job) {
  if (!job) return 'booked'
  if (job.pipeline_stage) return job.pipeline_stage
  switch (job.status) {
    case 'booked':
    case 'in_progress':
      return 'booked'
    case 'survey_complete':
    case 'quote_pending_approval':
    case 'quote_approved':
    case 'quote_rejected':
      return 'surveyed'
    case 'quote_sent':
      return 'quote_sent'
    case 'cancelled':
      return 'lost'
    default:
      return 'booked'
  }
}
