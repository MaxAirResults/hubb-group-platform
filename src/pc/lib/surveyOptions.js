// Option lists for the survey form (single source of truth, reused by PDFs).

export const PROPERTY_TYPES = [
  { value: 'terraced', label: 'Terraced' },
  { value: 'semi', label: 'Semi-detached' },
  { value: 'detached', label: 'Detached' },
  { value: 'flat', label: 'Flat' },
  { value: 'commercial', label: 'Commercial' },
]

export const PROPERTY_AGES = [
  { value: 'pre-1919', label: 'Pre-1919' },
  { value: '1919-1944', label: '1919–1944' },
  { value: '1945-1980', label: '1945–1980' },
  { value: 'post-1980', label: 'Post-1980' },
]

export const TENURES = [
  { value: 'owner-occupier', label: 'Owner-occupier' },
  { value: 'private-rented', label: 'Private rented' },
  { value: 'social-rented', label: 'Social rented' },
]

export const CONDITIONS = [
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Fair' },
  { value: 'poor', label: 'Poor' },
]

export const DAMP_TYPES = [
  { value: 'rising_damp', label: 'Rising Damp' },
  { value: 'penetrating_damp', label: 'Penetrating Damp' },
  { value: 'condensation', label: 'Condensation' },
  { value: 'mould_only', label: 'Mould' },
  { value: 'fungal_decay', label: 'Fungal Decay' },
  { value: 'wood_boring_insects', label: 'Wood Boring Insects' },
]

export const ROOM_NAMES = [
  'Living Room', 'Kitchen', 'Bathroom',
  'Bedroom 1', 'Bedroom 2', 'Bedroom 3', 'Bedroom 4',
  'Hallway', 'Loft', 'Basement', 'Other',
]

export const READING_TYPES = [
  { value: 'protimeter', label: 'Protimeter' },
  { value: 'carbide', label: 'Carbide' },
  { value: 'surface', label: 'Surface' },
]

export const MATERIALS = [
  { value: 'brick', label: 'Brick' },
  { value: 'plaster', label: 'Plaster' },
  { value: 'timber', label: 'Timber' },
  { value: 'concrete', label: 'Concrete' },
  { value: 'other', label: 'Other' },
]

export const ROOM_CONDITIONS = [
  { value: 'dry', label: 'Dry' },
  { value: 'damp', label: 'Damp' },
  { value: 'wet', label: 'Wet' },
  { value: 'saturated', label: 'Saturated' },
]

export const SEVERITIES = [
  { value: 'minor', label: 'Minor' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'severe', label: 'Severe' },
]

export const URGENCIES = [
  { value: 'non_urgent', label: 'Non-urgent' },
  { value: 'within_3_months', label: 'Address within 3 months' },
  { value: 'urgent', label: 'Urgent — within 4 weeks' },
  { value: 'immediate', label: 'Immediate action required' },
]

export const EXTERNAL_ITEMS = [
  { key: 'guttering', label: 'Guttering & downpipes' },
  { key: 'pointing_render', label: 'Pointing & render' },
  { key: 'ground_levels', label: 'Ground levels / DPC bridging' },
  { key: 'external_walls', label: 'External walls & brickwork' },
  { key: 'drainage', label: 'Drainage & gullies' },
  { key: 'roof', label: 'Roof (visible areas)' },
]

export const EXTERNAL_CONDITIONS = [
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Fair' },
  { value: 'poor', label: 'Poor' },
  { value: 'na', label: 'N/A' },
]

// Special photo "room" tags used for contextual capture.
export const FRONT_OF_PROPERTY = 'Front of Property'
export const EXTERNAL_TAG = 'External'

// Guarantee exclusions — site conditions captured at survey time that are
// carved out of the damp-proofing guarantee. Keys are stored on survey_data;
// labels render both on the survey form and on the certificate (keep in sync).
export const GUARANTEE_EXCLUSIONS = [
  { key: 'no_dpm', label: 'No damp proof membrane beneath the floor, or condition unverified. Excludes all moisture from or through the floor.' },
  { key: 'areas_not_inspected', label: 'Areas or elevations not inspected or not accessible at survey. Excludes those areas entirely.' },
  { key: 'external_defects', label: 'Pre-existing external defects not remedied under this contract (spalled masonry, missing pointing, cracked sills or ledges, defective rainwater goods).' },
  { key: 'above_access_height', label: 'External defects above the access height priced were not inspected or remedied.' },
  { key: 'concealed_walls', label: 'Walls concealed by insulation, dry lining or finishes could not be tested at survey.' },
  { key: 'recommendations_declined', label: "Recommendations in the survey report declined, deferred or omitted at customer's request." },
  { key: 'covering_by_others', label: 'Insulation, dry lining or coverings to be applied over the treated areas by the customer or others.' },
  { key: 'ongoing_works', label: 'Building, renovation or extension works by other contractors ongoing at the property.' },
  { key: 'condensation_known', label: 'Known condensation, ventilation or occupancy issues present.' },
]
