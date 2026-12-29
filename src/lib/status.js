// Pipelines are per division. This is pillar 3 ("shared core, division-specific
// forms") made concrete: the jobs table, the board, the schedule and the job
// page are shared; only this map changes when you switch team.
//
// Every pipeline starts at Booked. Enquiries and quoting-to-book live in GHL;
// a job reaches this platform the moment it is booked there.

const TONE = {
  grey: 'bg-white/10 text-white/70',
  blue: 'bg-blue-500/15 text-blue-300',
  cyan: 'bg-cyan-500/15 text-cyan-300',
  amber: 'bg-amber-500/15 text-amber-300',
  purple: 'bg-violet-500/15 text-violet-300',
  teal: 'bg-teal-500/15 text-teal-300',
  green: 'bg-emerald-500/15 text-emerald-300',
  red: 'bg-red-500/15 text-red-300',
}

// `open` = live work. `terminal` = nothing more to do. `invoiceable` = the
// office can raise the invoice from here.
export const PIPELINES = {
  // Leak Detection: the engineer does everything on site. Submitting the
  // report raises the invoice automatically (no office step), and the report
  // is held until the customer pays, then sent automatically.
  leak_detection: [
    { key: 'booked', label: 'Booked', tone: 'blue', open: true, field: true },
    { key: 'on_site', label: 'On site', tone: 'amber', open: true, field: true },
    { key: 'invoiced', label: 'Awaiting payment', tone: 'teal', open: true },
    { key: 'paid', label: 'Paid', tone: 'green' },
    { key: 'report_sent', label: 'Report sent', tone: 'green', terminal: true },
    { key: 'closed', label: 'Closed', tone: 'grey', terminal: true },   // done outside the app (invoiced in GHL), no-show, booked in error
    { key: 'cancelled', label: 'Cancelled', tone: 'red', terminal: true },
  ],
  // Property Care: the WORKS. Surveys and quotes live in the survey app; a job
  // lands here when a quote is accepted (synced in) or is booked by hand. The
  // office plans it, orders the materials, books the crew; the crew logs each
  // day; invoicing (deposit / balance) stays in the survey app's Xero flow.
  property_care: [
    { key: 'accepted', label: 'Accepted - plan it', tone: 'green', open: true },
    { key: 'materials', label: 'Materials to order', tone: 'amber', open: true },
    { key: 'works_booked', label: 'Works booked', tone: 'blue', open: true, field: true },
    { key: 'in_progress', label: 'In progress', tone: 'cyan', open: true, field: true },
    { key: 'snagging', label: 'Snagging', tone: 'purple', open: true, field: true },
    { key: 'works_complete', label: 'Works complete', tone: 'teal', open: true },
    { key: 'paid', label: 'Paid', tone: 'green', terminal: true },
    { key: 'lost', label: 'Lost / cancelled', tone: 'red', terminal: true },
  ],
  // A brand-new division gets this until it defines its own.
  default: [
    { key: 'booked', label: 'Booked', tone: 'blue', open: true, field: true },
    { key: 'on_site', label: 'On site', tone: 'amber', open: true, field: true },
    { key: 'invoiced', label: 'Awaiting payment', tone: 'teal', open: true },
    { key: 'paid', label: 'Paid', tone: 'green' },
    { key: 'report_sent', label: 'Report sent', tone: 'green', terminal: true },
    { key: 'cancelled', label: 'Cancelled', tone: 'red', terminal: true },
  ],
}

export const pipelineFor = (slug) => PIPELINES[slug] || PIPELINES.default

export function stageMeta(slug, key) {
  const s = pipelineFor(slug).find((x) => x.key === key)
  return s
    ? { ...s, badge: TONE[s.tone] }
    : { key, label: key || '-', badge: TONE.grey }
}

// Stages shown as board columns: everything except the terminal "bad" one.
export const boardStages = (slug) =>
  pipelineFor(slug).filter((s) => !['cancelled', 'lost'].includes(s.key))

export function nextStage(slug, key) {
  const cols = boardStages(slug)
  const i = cols.findIndex((s) => s.key === key)
  return i >= 0 && i < cols.length - 1 ? cols[i + 1] : null
}

export const isOpen = (slug, key) => Boolean(stageMeta(slug, key).open)
// Stages where the job is the engineer's to act on (shows in their Today).
export const isFieldActive = (slug, key) => Boolean(stageMeta(slug, key).field)
export const isInvoiceable = (slug, key) => Boolean(stageMeta(slug, key).invoiceable)
// A works pipeline (Property Care): planned by the office, logged day by day by the crew.
export const isWorks = (slug) => slug === 'property_care'
