// Single source of truth for job statuses: label + badge classes.
// Filled badges so they read clearly on both the dark surveyor UI and the
// light admin UI. Class strings are written as literals so Tailwind detects them.
export const STATUS = {
  booked: { label: 'Booked', badge: 'bg-status-booked text-white' },
  in_progress: { label: 'In Progress', badge: 'bg-status-progress text-black' },
  survey_complete: { label: 'Survey Complete', badge: 'bg-status-complete text-white' },
  quote_pending_approval: { label: 'Pending Approval', badge: 'bg-status-pending text-white' },
  quote_approved: { label: 'Approved', badge: 'bg-status-approved text-white' },
  quote_rejected: { label: 'Rejected', badge: 'bg-status-rejected text-white' },
  quote_sent: { label: 'Sent', badge: 'bg-status-sent text-white' },
  accepted: { label: 'Accepted', badge: 'bg-status-accepted text-white' },
  declined: { label: 'Declined', badge: 'bg-status-declined text-white' },
  cancelled: { label: 'Cancelled', badge: 'bg-neutral-500 text-white' },
}

export function statusMeta(status) {
  return STATUS[status] ?? { label: status, badge: 'bg-neutral-500 text-white' }
}

// Statuses offered as filter options in the surveyor "All Jobs" view.
export const SURVEYOR_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'booked', label: 'Booked' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'survey_complete', label: 'Complete' },
]
