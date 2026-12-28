// The Leak Detection Report - structure taken from the current customer
// report (mitti.com export, e.g. 2 Victoria Avenue, Grays, 29 Oct 2026):
//
//   Cover: site photo, address, date/time of inspection, engineer in charge
//   1. Inspection / Property Assessment
//     1.1 General Information  - "Description of work" narrative + work photos
//     1.2 Property Assessment  - ✔ / ✗ / N/A checklist + photo
//     1.3 Origin and Causes    - location, photo, cause (incl. Other → specify)
//     1.4 Repairs & Remediation - repair photos, remedial works, drying, time
//     1.5 Sign-off             - on-site engineer, signature, date/time (no customer signature)
//   2. Media summary          - every photo, numbered
//
// The hours / gas / materials sheet is NOT part of the report - it drives the
// invoice and the engineer's pay - so it is its own step in the form.

export const PHOTO_STEPS = [
  { key: 'site', label: 'Site photo', hint: 'Front of the property.' },
  { key: 'works', label: 'Investigation and works', hint: 'Everything you opened up, found and did.' },
  { key: 'assessment', label: 'Property assessment', hint: 'Standing water, cracks, visible damage.' },
  { key: 'origin', label: 'Origin of the leak', hint: 'The leak itself, once exposed.' },
  { key: 'repairs', label: 'Repair works completed', hint: 'The finished repair.' },
  // Internal: receipts for materials. Office only, never printed on the report.
  { key: 'receipts', label: 'Receipts', hint: 'A photo of each receipt for the materials you bought.', internal: true },
]

export const OPTIONS = {
  property_type: [
    { value: 'house', label: 'House' }, { value: 'flat', label: 'Flat' },
    { value: 'bungalow', label: 'Bungalow' }, { value: 'commercial', label: 'Commercial' },
  ],
  methods: [
    { value: 'thermal', label: 'Thermal imaging' }, { value: 'acoustic', label: 'Acoustic listening' },
    { value: 'tracer_gas', label: 'Tracer gas' }, { value: 'moisture', label: 'Moisture meter' },
    { value: 'pressure', label: 'Pressure test' }, { value: 'cctv', label: 'CCTV drain camera' },
    { value: 'dye', label: 'Dye test' }, { value: 'endoscope', label: 'Endoscope' },
  ],
  // 1.2 - each answered yes / no / n/a
  checklist: [
    { key: 'standing_water', label: 'Is there any evidence of standing water?' },
    { key: 'tank_cylinder_boiler', label: 'Any leaks from water tank, cylinder or boiler?' },
    { key: 'cracks', label: 'Any significant cracks in walls or ceilings?' },
    { key: 'visible_damage', label: 'Any visible damage?' },
  ],
  yes_no_na: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'na', label: 'N/A' }],
  // 1.3
  cause: [
    { value: 'corroded_pipe', label: 'Corroded pipework' },
    { value: 'failed_joint', label: 'Failed joint or fitting' },
    { value: 'screw_nail', label: 'Screw or nail through pipe' },
    { value: 'burst', label: 'Burst or split pipe' },
    { value: 'appliance_seal', label: 'Appliance or seal failure' },
    { value: 'waste', label: 'Waste or drainage' },
    { value: 'rainwater', label: 'Roof or rainwater ingress' },
    { value: 'mains', label: 'Mains supply' },
    { value: 'other', label: 'Other - specify' },
  ],
  system: [
    { value: 'heating', label: 'Central heating' }, { value: 'mains', label: 'Mains / cold feed' },
    { value: 'hot', label: 'Hot water' }, { value: 'waste', label: 'Waste' }, { value: 'external', label: 'External' },
  ],
}

const toMap = (list) => Object.fromEntries(list.map((o) => [o.value, o.label]))
export const REPORT_LABELS = {
  property_type: toMap(OPTIONS.property_type), methods: toMap(OPTIONS.methods),
  yes_no_na: toMap(OPTIONS.yes_no_na), cause: toMap(OPTIONS.cause), system: toMap(OPTIONS.system),
}

export const EMPTY_REPORT = {
  // cover
  arrived_at: '', occupant_present: 'yes', property_type: '',
  // 1.1 general information
  work_title: '', work_description: '', damage_and_recommendations: '', limitations: '',
  methods: [],
  // 1.2 property assessment
  checklist: {},                 // { standing_water: 'yes' | 'no' | 'na', … }
  // 1.3 origin and causes
  leak_found: '', system: '', location: '', cause: '', cause_other: '',
  // 1.4 repairs & remediation
  repair_completed: '', remedial_required: '', drying_required: '', remedial_estimate: '',
  // 1.5 sign-off
  engineer_signature: '',
  photos: [],                    // [{ id, step, data, caption }]
}
