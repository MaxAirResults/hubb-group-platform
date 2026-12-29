// The Close stage: which open quotes need what, today.
export const LOST_REASONS = [
  { key: 'price', label: 'Price' },
  { key: 'timing', label: 'Timing / not yet' },
  { key: 'went_elsewhere', label: 'Went elsewhere' },
  { key: 'no_answer', label: 'No answer' },
  { key: 'not_needed', label: 'Decided not to' },
  { key: 'other', label: 'Other' },
]
export const CHANNELS = [
  { key: 'call', label: 'Call' }, { key: 'whatsapp', label: 'WhatsApp' }, { key: 'sms', label: 'Text' },
  { key: 'email', label: 'Email' }, { key: 'visit', label: 'Visit' }, { key: 'note', label: 'Note' },
]
export const BUCKETS = [
  { key: 'fresh', label: 'Fresh', hint: 'Quoted in the last 2 days, not yet followed up' },
  { key: 'chasing', label: 'Chasing', hint: 'Follow-up due' },
  { key: 'parked', label: 'Parked', hint: 'Customer gave a later date' },
  { key: 'help', label: 'Help needed', hint: 'Open a week or more, the team can step in' },
  { key: 'stale', label: 'Stale', hint: 'No date and nothing logged for 3 weeks' },
]
const DAY = 86400e3
export const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
export const daysSince = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / DAY) : null)
export const isOpenQuote = (job) => ['quote_sent', 'report_sent'].includes(job.pipeline_stage) && !job.close_outcome
// When the customer last got the quote: the sent stamp on the best quote, else the job's last update.
export const quotedAt = (job, quote) => quote?.sent_to_customer_at || quote?.customer_responded_at || job.updated_at
export function bucketOf(job, quote) {
  const t = today()
  if (job.close_next_at && job.close_next_at > t) return 'parked'
  const sent = daysSince(quotedAt(job, quote)) ?? 0
  const lastActivity = Math.min(sent, daysSince(job.last_touch_at) ?? 9999)
  if (lastActivity >= 21 && !job.close_next_at) return 'stale'
  if (sent >= 7) return 'help'
  if (sent < 2 && !job.last_touch_at) return 'fresh'
  return 'chasing'
}
export const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
export const niceDay = (ymd) => (ymd ? new Date(ymd + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '')
