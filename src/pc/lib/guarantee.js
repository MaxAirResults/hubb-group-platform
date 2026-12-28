// Guarantee Certificate business logic — pure, framework-agnostic (runs in the
// browser, Node scripts and serverless functions). Legal rules: do not simplify.

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

// Damp work-type classification for a guaranteed quote line.
export const DAMP_WORK_TYPES = [
  { value: 'chemical_dpc', label: 'Chemical damp-proof course' },
  { value: 'timber_treatment', label: 'Timber treatment / preservative' },
  { value: 'waterproof_render', label: 'Waterproof render / tanking' },
  { value: 'structural_waterproofing', label: 'Structural waterproofing (below ground)' },
  { value: 'replastering', label: 'Replastering (decorative finish)' },
]
export const dampWorkTypeLabel = (v) =>
  DAMP_WORK_TYPES.find((t) => t.value === v)?.label || v || '—'

// ── 2.1 Period resolution (years) ────────────────────────────────
// HUBB standard: Chemical DPC and Waterproof render/tanking are guaranteed
//   20 years. Timber treatment: 20 with a manufacturer guarantee, else 10.
//   Structural waterproofing: 10. Replastering: 1.
// Anything not a damp-proofing type: 0 (not guaranteed → excluded).
export function resolveGuaranteePeriod(dampWorkType, hasManufacturerGuarantee, opts = {}) {
  const mfr = !!hasManufacturerGuarantee
  switch (dampWorkType) {
    case 'chemical_dpc':
      return 20
    case 'waterproof_render':
      return 20
    case 'timber_treatment':
      return mfr ? 20 : 10
    case 'structural_waterproofing':
      return 10
    case 'replastering':
      return 1
    default:
      return 0
  }
}

// ── 2.2 Dates ────────────────────────────────────────────────────
const toISODate = (d) => {
  const dt = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(dt.getTime())) return null
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

// Commencement = the LATER of practical completion and payment-in-full.
// Returns an ISO date string, or null if either is missing.
export function computeCommencement(practicalCompletionDate, paymentReceivedDate) {
  if (!practicalCompletionDate || !paymentReceivedDate) return null
  const a = new Date(practicalCompletionDate)
  const b = new Date(paymentReceivedDate)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
  return toISODate(a > b ? a : b)
}

export function addYears(dateISO, years) {
  const d = new Date(dateISO)
  if (Number.isNaN(d.getTime())) return null
  d.setFullYear(d.getFullYear() + (Number(years) || 0))
  return toISODate(d)
}

// ── 2.3 Generation gates ─────────────────────────────────────────
// Pure evaluation over already-loaded data. Returns { ok, blockers[] }.
export function evaluateGates({ job, survey, lines, settings, existingIssued }) {
  const blockers = []
  if (!job?.payment_received_at)
    blockers.push('Payment in full has not been recorded against this job.')
  if (!job?.practical_completion_date)
    blockers.push('Practical completion date is not set.')
  if (!survey?.guarantee_exclusions_completed_at)
    blockers.push('The surveyor has not completed the guarantee exclusions checklist.')
  const dampLines = (lines || []).filter((l) => l.is_damp_proofing && !l.is_ibg)
  if (!dampLines.length)
    blockers.push('No quote lines are marked as damp proofing work, so there is nothing to guarantee.')
  if (!settings?.legal_entity_name || !settings?.company_number || /placeholder/i.test(settings.company_number))
    blockers.push('Company legal entity details are not configured in settings.')
  if (!settings?.current_terms_version || /draft/i.test(settings.current_terms_version))
    blockers.push('The guarantee terms document version is not configured in settings.')
  if (existingIssued)
    blockers.push('A guarantee has already been issued for this job.')
  return { ok: blockers.length === 0, blockers }
}

// ── Draft assembly (snapshot fields for the guarantee row) ───────
export function buildGuaranteeDraft({
  job, survey, lines, settings,
  hasManufacturerGuarantee = false, manufacturerProvider = null, manufacturerRef = null,
  ibg = null,
}) {
  const dampLines = (lines || []).filter((l) => l.is_damp_proofing && !l.is_ibg)
  const jobHasGuaranteedDpc = dampLines.some((l) => l.damp_work_type === 'chemical_dpc')
  const commencement_date = computeCommencement(job.practical_completion_date, job.payment_received_at)

  const guaranteed_items = dampLines.map((l) => {
    const period_years = resolveGuaranteePeriod(l.damp_work_type, hasManufacturerGuarantee, { jobHasGuaranteedDpc })
    return {
      description: l.description,
      specification: l.specification || '',
      quantity: l.quantity,
      unit: l.unit,
      damp_work_type: l.damp_work_type || null,
      period_years,
      expiry_date: commencement_date ? addYears(commencement_date, period_years) : null,
    }
  })

  const excluded_items = (lines || [])
    .filter((l) => !l.is_damp_proofing && !l.is_ibg)
    .map((l) => ({ description: l.description, specification: l.specification || '', quantity: l.quantity, unit: l.unit }))

  const guaranteed_value_ex_vat = round2(
    dampLines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0), 0)
  )

  // Certificate-level expiry = the latest item expiry.
  const expiry_date = guaranteed_items.reduce(
    (latest, it) => (it.expiry_date && (!latest || it.expiry_date > latest) ? it.expiry_date : latest),
    null
  )

  return {
    customer_name: job.customer_name,
    property_address: [job.property_address, job.property_postcode].filter(Boolean).join(', '),
    defect_description: survey?.primary_cause || survey?.summary_findings || '—',
    legal_entity_name: settings.legal_entity_name,
    company_number: settings.company_number,
    guaranteed_items,
    excluded_items,
    guaranteed_value_ex_vat,
    manufacturer_guarantee_provider: hasManufacturerGuarantee ? manufacturerProvider : null,
    manufacturer_guarantee_ref: hasManufacturerGuarantee ? manufacturerRef : null,
    exclusions: survey?.guarantee_exclusions || [],
    exclusions_other: survey?.guarantee_exclusions_other || null,
    terms_version: settings.current_terms_version,
    ibg_provider: ibg?.provider || null,
    ibg_policy_number: ibg?.policyNumber || null,
    ibg_term_years: ibg?.termYears || null,
    commencement_date,
    expiry_date,
  }
}
