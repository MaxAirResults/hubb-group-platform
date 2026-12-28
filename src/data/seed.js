// Seed data for the prototype. Every shape here mirrors a planned table, and
// every business row carries `division_id` - the column row-level security
// will enforce once Supabase is wired in.

import { todayISO, addDays } from '../lib/dates'

export function seed() {
  const T = todayISO()
  const d = (n) => addDays(T, n)
  const ts = (n, hhmm = '09:00') => `${d(n)}T${hhmm}:00`

  const divisions = [
    {
      id: 'leak', slug: 'leak_detection', name: 'Leak Detection',
      legal_entity: 'HUBB Group Maintenance Ltd', accent: '#22d3ee',
      vat_rate: 20, active: true,
      settings: { job_prefix: 'LD', field_role: 'engineer', field_label: 'Engineer',
        report_label: 'Leak Detection Report', billing: 'time_and_materials', materials_markup_pct: 45,
        // Engineer pay is a share of what was invoiced on the job, not an hourly
        // wage. Materials are reimbursed at cost, up to a cap (figure TBC).
        pay: { labour_share_pct: 45, gas_share_pct: 50, materials_reimburse_pct: 100, materials_cap: null },
        // Printed on the report and the invoice.
        company: { address: 'Earls Colne, Colchester, Essex', phone: '01787 000 000', email: 'leaks@hubbgroupltd.co.uk',
          website: 'hubbgroupltd.co.uk', company_no: 'TBC', vat_no: 'TBC', bank: 'HUBB Group Maintenance Ltd · sort code TBC · account TBC',
          payment_terms: 'Payment is due on receipt. Your report is released as soon as payment clears.' },
        // Sent automatically at each step. {{placeholders}} are filled from the job.
        templates: {
          booking_confirmed: { channel: 'whatsapp', body: 'Hi {{first_name}}, your leak detection visit is booked for {{date}} at {{time}}. Our engineer {{engineer}} will call ahead. Job ref {{job_number}} - HUBB Group.' },
          invoice: { channel: 'email', subject: 'Your HUBB Group invoice {{invoice_number}}', body: 'Hi {{first_name}},\n\nThanks for having us out today. Your invoice {{invoice_number}} for {{total}} is attached, and you can pay securely here: {{payment_link}}\n\nYour Leak Detection Report will be emailed to you automatically as soon as payment is received.\n\nHUBB Group Maintenance Ltd' },
          report: { channel: 'email', subject: 'Your Leak Detection Report - {{job_number}}', body: 'Hi {{first_name}},\n\nThank you for your payment. Your Leak Detection Report for {{address}} is attached.\n\nIf you have any questions about the findings, reply to this email or call us on {{company_phone}}.\n\nHUBB Group Maintenance Ltd' },
          payment_reminder: { channel: 'whatsapp', body: 'Hi {{first_name}}, a reminder that invoice {{invoice_number}} for {{total}} is still outstanding. Pay here: {{payment_link}} - your report is sent the moment it clears. Thanks, HUBB Group.' },
        } },
    },
    {
      id: 'care', slug: 'property_care', name: 'Property Care',
      legal_entity: 'HUBB Group Property Care Ltd', accent: '#f5c518',
      vat_rate: 20, active: true,
      settings: { job_prefix: 'PC', field_role: 'surveyor', field_label: 'Surveyor',
        report_label: 'Damp & Mould Survey', billing: 'quote', materials_markup_pct: null, pay: null,
        company: { address: 'Earls Colne, Colchester, Essex', phone: '01787 000 000', email: 'hello@hubbgroupltd.co.uk', website: 'hubbgroupltd.co.uk', company_no: 'TBC', vat_no: 'TBC', bank: '', payment_terms: '' },
        templates: {} },
    },
  ]

  // `password` is a DEMO field - the prototype checks it locally. In the real
  // app sign-in goes to Supabase auth and no password is ever stored here.
  const people = [
    { id: 'max', full_name: 'Max', email: 'max@airresults.com', phone: '07700 900001', is_group_owner: true, password: 'max-2026' },
    { id: 'lewis', full_name: 'Lewis', email: 'lewis@hubbgroupltd.co.uk', phone: '07700 900002', is_group_owner: false, password: 'lewis-2026' },
    { id: 'keira', full_name: 'Keira Lamb', email: 'office@hubbgroupltd.co.uk', phone: '07700 900006', is_group_owner: false, password: 'keira-2026' },
    { id: 'dan', full_name: 'Dan Whitfield', email: 'dan@hubbgroupltd.co.uk', phone: '07700 900003', is_group_owner: false, password: 'dan-2026' },
    { id: 'ryan', full_name: 'Ryan Hale', email: 'ryan@hubbgroupltd.co.uk', phone: '07700 900004', is_group_owner: false, password: 'ryan-2026' },
    { id: 'sophie', full_name: 'Sophie Grant', email: 'sophie@hubbgroupltd.co.uk', phone: '07700 900005', is_group_owner: false, password: 'sophie-2026' },
  ]

  // One row per (division, person). A person can hold a different role in
  // each division. This is the table RLS reads.
  const members = [
    { division_id: 'leak', profile_id: 'keira', role: 'manager' },
    { division_id: 'care', profile_id: 'keira', role: 'manager' },
    { division_id: 'care', profile_id: 'lewis', role: 'admin' },
    { division_id: 'leak', profile_id: 'dan', role: 'engineer' },
    { division_id: 'leak', profile_id: 'ryan', role: 'engineer' },
    { division_id: 'care', profile_id: 'sophie', role: 'surveyor' },
  ]

  // Every job arrived from GHL when it was booked there, so it carries the GHL
  // contact and appointment ids - the keys the reconciler uses to keep the
  // schedule in step. `source` is the lead source GHL recorded.
  let seq = 0
  const job = (o) => ({
    priority: 'standard', source: 'Google Ads', assigned_to: null,
    scheduled_date: null, scheduled_time: null, created_at: ts(0, '08:00'),
    ghl_contact_id: `ghl-c-${String(++seq).padStart(3, '0')}`,
    ghl_appointment_id: `ghl-a-${String(seq).padStart(3, '0')}`,
    synced_at: o.created_at || ts(0, '08:00'),
    ...o,
  })

  const jobs = [
    job({ id: 'j1', division_id: 'leak', job_number: 'LD-2026-0141', status: 'on_site', priority: 'emergency',
      customer_name: 'Hannah Pryce', customer_phone: '07700 900211', customer_email: 'h.pryce@example.co.uk',
      address: '14 Mill Lane, Earls Colne', postcode: 'CO6 2QX',
      scheduled_date: d(0), scheduled_time: '08:30', assigned_to: 'dan', created_at: ts(-1, '16:05'),
      reported: 'Water staining to kitchen ceiling, mains pressure dropping overnight.' }),
    job({ id: 'j2', division_id: 'leak', job_number: 'LD-2026-0142', status: 'booked', priority: 'urgent',
      customer_name: 'Oakfield Housing', customer_phone: '01376 900100', customer_email: 'repairs@oakfieldhousing.co.uk',
      address: 'Flat 6, Sorrell Court, Braintree', postcode: 'CM7 1LP', source: 'Housing association',
      scheduled_date: d(0), scheduled_time: '13:00', assigned_to: 'ryan', created_at: ts(0, '07:20'),
      reported: 'Communal riser suspected. Access via concierge, ask for Pat.' }),
    job({ id: 'j3', division_id: 'leak', job_number: 'LD-2026-0140', status: 'invoiced',
      customer_name: 'Rupert Vaughn', customer_phone: '07700 900212', customer_email: 'r.vaughn@example.com',
      address: '2 The Limes, Coggeshall', postcode: 'CO6 1NT',
      scheduled_date: d(-1), scheduled_time: '10:00', assigned_to: 'dan', created_at: ts(-2, '11:40'),
      reported: 'Heating losing pressure daily. Warm patch to hallway floor.' }),
    job({ id: 'j4', division_id: 'leak', job_number: 'LD-2026-0139', status: 'report_sent',
      customer_name: 'Claremont Loss Adjusters', customer_phone: '0203 900 4455', customer_email: 'claims@claremont-la.co.uk',
      address: '31 Hadleigh Road, Ipswich', postcode: 'IP2 0DE', source: 'Loss adjuster',
      scheduled_date: d(-3), scheduled_time: '09:00', assigned_to: 'ryan', created_at: ts(-5, '14:00'),
      reported: 'Claim ref CL-88412. Locate and report only - no repair without authority.' }),
    job({ id: 'j5', division_id: 'leak', job_number: 'LD-2026-0138', status: 'invoiced',
      customer_name: 'Tessa Moreland', customer_phone: '07700 900213', customer_email: 't.moreland@example.co.uk',
      address: '8 Chapel Hill, Halstead', postcode: 'CO9 2DA',
      scheduled_date: d(-4), scheduled_time: '14:30', assigned_to: 'dan', created_at: ts(-6, '09:15'),
      reported: 'Leak under bath. Fixed same visit.' }),
    job({ id: 'j6', division_id: 'leak', job_number: 'LD-2026-0143', status: 'booked',
      customer_name: 'Niall Breeze', customer_phone: '07700 900214', customer_email: 'n.breeze@example.com',
      address: '77 Bergholt Road, Colchester', postcode: 'CO4 5AA',
      scheduled_date: d(1), scheduled_time: '11:00', assigned_to: 'ryan', created_at: ts(0, '08:50'),
      reported: 'Unexplained damp patch to utility wall.' }),
    job({ id: 'j7', division_id: 'leak', job_number: 'LD-2026-0144', status: 'booked', priority: 'urgent',
      customer_name: 'Marcus Ovenden', customer_phone: '07700 900215', customer_email: 'm.ovenden@example.co.uk',
      address: '5 Priory Walk, Sudbury', postcode: 'CO10 1LA', created_at: ts(0, '07:42'),
      scheduled_date: d(0), scheduled_time: '15:30', assigned_to: null,
      reported: 'Meter spinning with all taps off. Wants someone today.' }),
    job({ id: 'j8', division_id: 'leak', job_number: 'LD-2026-0137', status: 'report_sent',
      customer_name: 'Gwen Ashby', customer_phone: '07700 900216', customer_email: 'g.ashby@example.com',
      address: '19 Fordham Road, Newmarket', postcode: 'CB8 7AA', source: 'Repeat customer',
      scheduled_date: d(-8), scheduled_time: '09:30', assigned_to: 'dan', created_at: ts(-10, '10:00'),
      reported: 'Pool pipework leak.' }),

    // Property Care rows exist to prove the switcher. Built properly in Phase 4.
    job({ id: 'j20', division_id: 'care', job_number: 'PC-2026-0088', status: 'surveyed',
      customer_name: 'Adeline Royce', customer_phone: '07700 900301', customer_email: 'a.royce@example.co.uk',
      address: '3 Victoria Terrace, Witham', postcode: 'CM8 2LH',
      scheduled_date: d(-1), scheduled_time: '10:00', assigned_to: 'sophie', created_at: ts(-4, '12:00'),
      reported: 'Rising damp to front elevation, mould to rear bedroom.' }),
    job({ id: 'j21', division_id: 'care', job_number: 'PC-2026-0089', status: 'quote_sent',
      customer_name: 'Bramley Lettings', customer_phone: '01245 900220', customer_email: 'maintenance@bramleylettings.co.uk',
      address: '12a High Street, Maldon', postcode: 'CM9 5PN', source: 'Letting agent',
      scheduled_date: d(-6), scheduled_time: '13:30', assigned_to: 'sophie', created_at: ts(-9, '15:30'),
      reported: 'Tenant complaint. PIV plus mould remediation quoted.' }),
    job({ id: 'j22', division_id: 'care', job_number: 'PC-2026-0090', status: 'booked',
      customer_name: 'Howard Linley', customer_phone: '07700 900302', customer_email: 'h.linley@example.com',
      address: '46 Shrub End Road, Colchester', postcode: 'CO3 4RG',
      scheduled_date: d(2), scheduled_time: '09:00', assigned_to: 'sophie', created_at: ts(0, '09:05'),
      reported: 'Black mould to two bedrooms, condensation suspected.' }),
  ]

  // Field reports already filed, keyed by job. The Leak one is the shape the
  // report form writes.
  // Filed reports, in the shape the report form writes (leakReportSchema.js).
  const reports = [
    { job_id: 'j3', division_id: 'leak', submitted_at: ts(-1, '13:20'), signed_at: ts(-1, '13:20'), by: 'dan',
      arrived_at: '10:05', occupant_present: 'yes', property_type: 'house',
      work_title: 'Trace and Access Report - Central Heating Pipework Leak',
      work_description: 'On arrival at the property, trace and access works were undertaken at the client\'s request following reports of the heating losing pressure daily and a warm patch to the hallway floor.\n\nThermal imaging identified a hot spot 2.1m from the front door. Tracer gas was introduced to the heating circuit and detected at the same point. The hallway screed was opened and a corroded compression joint on the heating flow pipe was exposed.\n\nWith the client\'s permission the joint was isolated and capped so the system could be refilled and the remainder of the property kept warm.',
      damage_and_recommendations: 'The screed and hallway floor finish are saturated around the leak. It is recommended that the area is dried with suitable dehumidifiers and moisture levels assessed before any reinstatement.',
      limitations: 'The inspection was limited to the identified area of the heating flow pipework. The remainder of the concealed pipework was not exposed.',
      methods: ['thermal', 'acoustic', 'tracer_gas'],
      checklist: { standing_water: 'no', tank_cylinder_boiler: 'na', cracks: 'no', visible_damage: 'yes' },
      leak_found: 'yes', system: 'heating', location: 'Hallway, under the screed, 2.1m from the front door', cause: 'corroded_pipe', cause_other: '',
      repair_completed: 'no', remedial_required: 'Excavate screed and re-pipe the affected section in 22mm copper. Quote to follow.', drying_required: 'yes', remedial_estimate: '1 day once dry',
      hours: 3.5, tracer_gas: true, out_of_hours: false, office_notes: '', engineer_signature: '' },
    { job_id: 'j4', division_id: 'leak', submitted_at: ts(-3, '12:10'), signed_at: ts(-3, '12:10'), by: 'ryan',
      arrived_at: '09:10', occupant_present: 'no', property_type: 'house',
      work_title: 'Leak Detection Report - Bathroom Waste',
      work_description: 'Attended at the request of the loss adjuster to locate the source of staining to the kitchen ceiling. Moisture readings were elevated directly below the first-floor bathroom. The bath panel was removed and the waste trap was found to be leaking at the seal when the bath was drained.',
      damage_and_recommendations: 'Kitchen ceiling plasterboard is stained but sound. Allow to dry and redecorate.',
      limitations: 'Report only - no repair carried out pending authority from the adjuster.',
      methods: ['thermal', 'moisture'],
      checklist: { standing_water: 'no', tank_cylinder_boiler: 'no', cracks: 'no', visible_damage: 'yes' },
      leak_found: 'yes', system: 'waste', location: 'Bath waste trap, first-floor bathroom', cause: 'failed_joint', cause_other: '',
      repair_completed: 'no', remedial_required: 'Replace waste trap and seal. Make good ceiling.', drying_required: 'na', remedial_estimate: 'Half a day',
      hours: 2, tracer_gas: false, out_of_hours: false, office_notes: 'Send to Claremont, ref CL-88412.', engineer_signature: '', sent_at: ts(-2, '09:40'), sent_to: 'claims@claremont-la.co.uk' },
    { job_id: 'j5', division_id: 'leak', submitted_at: ts(-4, '16:30'), signed_at: ts(-4, '16:30'), by: 'dan',
      arrived_at: '14:30', occupant_present: 'yes', property_type: 'house',
      work_title: 'Leak Detection and Repair - Bathroom Cold Feed',
      work_description: 'Damp patch to the wall below the bathroom. Acoustic listening and moisture readings traced the leak to a weeping compression joint on the cold feed under the bath. Joint remade and tested under mains pressure with no further leak.',
      damage_and_recommendations: 'Minor damp to the plaster - allow to dry naturally.', limitations: '',
      methods: ['moisture', 'acoustic'],
      checklist: { standing_water: 'no', tank_cylinder_boiler: 'no', cracks: 'no', visible_damage: 'yes' },
      leak_found: 'yes', system: 'mains', location: 'Under the bath, behind the panel', cause: 'failed_joint', cause_other: '',
      repair_completed: 'yes', remedial_required: 'None.', drying_required: 'no', remedial_estimate: '',
      hours: 2, tracer_gas: false, out_of_hours: false, office_notes: '', engineer_signature: '' },
    { job_id: 'j8', division_id: 'leak', submitted_at: ts(-8, '12:30'), signed_at: ts(-8, '12:30'), by: 'dan',
      arrived_at: '09:30', occupant_present: 'yes', property_type: 'house',
      work_title: 'Leak Detection and Repair - Pool Pipework',
      work_description: 'Pressure test on the pool return line failed. The line was traced and a fractured joint found 4m from the pump house. Joint cut out and replaced; line re-tested and held pressure.',
      damage_and_recommendations: '', limitations: '', methods: ['pressure', 'acoustic'],
      checklist: { standing_water: 'yes', tank_cylinder_boiler: 'na', cracks: 'no', visible_damage: 'no' },
      leak_found: 'yes', system: 'external', location: 'Pool return line, 4m from the pump house', cause: 'burst', cause_other: '',
      repair_completed: 'yes', remedial_required: 'None.', drying_required: 'no', remedial_estimate: '',
      hours: 3, tracer_gas: false, out_of_hours: false, office_notes: '', engineer_signature: '', sent_at: ts(-7, '10:31'), sent_to: 'g.ashby@example.com' },
  ]

  const invoices = [
    { id: 'inv0', job_id: 'j3', division_id: 'leak', number: 'INV-LD-0230', status: 'raised', auto: true,
      lines: [{ description: 'Leak detection - on-site hours', qty: 3.5, unit: 'hr', unit_price: 110 },
              { description: 'Tracer gas detection', qty: 1, unit: 'item', unit_price: 250 },
              { description: 'Materials - Isolation valve 15mm', qty: 1, unit: 'item', unit_price: 26.10 },
              { description: 'Materials - 15mm compression fittings', qty: 4, unit: 'item', unit_price: 8.70 }],
      raised_at: ts(-1, '13:21'), paid_at: null },
    { id: 'inv1', job_id: 'j5', division_id: 'leak', number: 'INV-LD-0231', status: 'raised', auto: true,
      lines: [{ description: 'Leak detection - on-site hours', qty: 2, unit: 'hr', unit_price: 110 },
              { description: 'Materials - Flexi tap connector', qty: 1, unit: 'item', unit_price: 26.10 }],
      raised_at: ts(-4, '16:31'), paid_at: null },
    { id: 'inv3', job_id: 'j4', division_id: 'leak', number: 'INV-LD-0229', status: 'paid', auto: true,
      lines: [{ description: 'Leak detection - on-site hours', qty: 2, unit: 'hr', unit_price: 110 }],
      raised_at: ts(-3, '12:11'), paid_at: ts(-2, '09:40') },
    { id: 'inv2', job_id: 'j8', division_id: 'leak', number: 'INV-LD-0228', status: 'paid', auto: true,
      lines: [{ description: 'Leak detection - on-site hours', qty: 3, unit: 'hr', unit_price: 110 }],
      raised_at: ts(-8, '12:31'), paid_at: ts(-7, '10:30') },
  ]

  // The leak figures are Max's confirmed rates. Anything not confirmed is
  // `tbc: true` and shows as such rather than being guessed.
  const rates = [
    { id: 'r1', division_id: 'leak', category: 'Labour', description: 'Leak detection - hourly rate', unit: 'hr', unit_price: 110, tbc: false },
    { id: 'r2', division_id: 'leak', category: 'Labour', description: 'Out-of-hours - hourly rate', unit: 'hr', unit_price: 130, tbc: false },
    { id: 'r3', division_id: 'leak', category: 'Detection', description: 'Tracer gas detection', unit: 'item', unit_price: 250, tbc: false },
    { id: 'r10', division_id: 'care', category: 'Damp proofing', description: 'Chemical DPC injection', unit: 'm', unit_price: 45, tbc: false },
    { id: 'r11', division_id: 'care', category: 'Mould remediation', description: 'HEPA mould treatment - moderate', unit: 'item', unit_price: 750, tbc: false },
    { id: 'r12', division_id: 'care', category: 'Ventilation', description: 'PIV unit supply and install', unit: 'item', unit_price: 595, tbc: false },
    { id: 'r13', division_id: 'care', category: 'Survey', description: 'Damp and mould survey', unit: 'item', unit_price: 200, tbc: false },
  ]

  // Mirrors the planned `division_integration_status` VIEW - status only.
  // Tokens live in a service-role-only table and never reach the browser.
  const integrations = [
    { division_id: 'leak', provider: 'xero', connected: false, account: null, note: 'Confirm whether Leak has its own Xero org' },
    { division_id: 'leak', provider: 'ghl', connected: false, account: null, note: 'Confirm the Leak Detection sub-account' },
    { division_id: 'leak', provider: 'stripe', connected: false, account: null, note: 'Confirm whether Leak has its own Stripe' },
    { division_id: 'leak', provider: 'whatsapp', connected: false, account: null, note: 'Sends via the GHL sub-account' },
    { division_id: 'care', provider: 'xero', connected: true, account: 'HUBB Group Property Care Ltd', note: '' },
    { division_id: 'care', provider: 'ghl', connected: true, account: 'Property Care sub-account', note: '' },
    { division_id: 'care', provider: 'stripe', connected: true, account: 'HUBB Property Care', note: '' },
    { division_id: 'care', provider: 'whatsapp', connected: true, account: 'Property Care sub-account', note: '' },
  ]

  // On-site time only - the clock runs from "I'm on site" to submit. That is
  // what the customer is charged for and the only hours that count for pay.
  // `end: null` = still clocked on.
  const te = (o) => ({ kind: 'on_site', billable: true, out_of_hours: false, note: '', ...o })
  const time_entries = [
    te({ id: 't1', job_id: 'j1', division_id: 'leak', profile_id: 'dan', date: d(0), start: '08:34', end: null, hours: null }),
    te({ id: 't2', job_id: 'j3', division_id: 'leak', profile_id: 'dan', date: d(-1), start: '10:05', end: '13:35', hours: 3.5 }),
    te({ id: 't4', job_id: 'j4', division_id: 'leak', profile_id: 'ryan', date: d(-3), start: '09:10', end: '11:10', hours: 2 }),
    te({ id: 't6', job_id: 'j5', division_id: 'leak', profile_id: 'dan', date: d(-4), start: '14:30', end: '16:30', hours: 2 }),
    te({ id: 't7', job_id: 'j8', division_id: 'leak', profile_id: 'dan', date: d(-8), start: '09:30', end: '12:30', hours: 3 }),
    te({ id: 't8', job_id: 'j20', division_id: 'care', profile_id: 'sophie', date: d(-1), start: '10:00', end: '12:00', hours: 2 }),
  ]

  // One pay item per submitted job: the engineer's share of what was invoiced.
  // 45% of on-site hours, 50% of tracer gas, materials reimbursed at cost.
  // `status`: held (customer hasn't paid) → due (customer paid; `earned` is
  // that date and decides which month's run it falls in) → approved → paid.
  const pay_items = [
    { id: 'p1', job_id: 'j3', division_id: 'leak', profile_id: 'dan', date: d(-1), earned: null, hours: 3.5, labour: 173.25, gas: 125, materials: 42, materials_cost: 42, capped: false, total: 340.25, status: 'held' },
    { id: 'p2', job_id: 'j4', division_id: 'leak', profile_id: 'ryan', date: d(-3), earned: d(-2), hours: 2, labour: 99, gas: 0, materials: 0, materials_cost: 0, capped: false, total: 99, status: 'approved' },
    { id: 'p3', job_id: 'j5', division_id: 'leak', profile_id: 'dan', date: d(-4), earned: null, hours: 2, labour: 99, gas: 0, materials: 18, materials_cost: 18, capped: false, total: 117, status: 'held' },
    { id: 'p4', job_id: 'j8', division_id: 'leak', profile_id: 'dan', date: d(-8), earned: d(-7), hours: 3, labour: 148.5, gas: 0, materials: 0, materials_cost: 0, capped: false, total: 148.5, status: 'paid' },
  ]

  // Materials at cost, per job. Sell price = cost + the division's mark-up.
  const materials = [
    { id: 'm1', job_id: 'j3', division_id: 'leak', profile_id: 'dan', description: 'Isolation valve 15mm', supplier: 'Screwfix', qty: 1, unit_cost: 18, source: 'report' },
    { id: 'm2', job_id: 'j3', division_id: 'leak', profile_id: 'dan', description: '15mm compression fittings', supplier: 'Screwfix', qty: 4, unit_cost: 6, source: 'report' },
    { id: 'm3', job_id: 'j5', division_id: 'leak', profile_id: 'dan', description: 'Flexi tap connector', supplier: 'Van stock', qty: 1, unit_cost: 18, source: 'report' },
  ]

  // Everything sent to a customer, by whom (system/person), on which channel.
  const messages = [
    { id: 'mg1', job_id: 'j1', division_id: 'leak', at: ts(-1, '16:06'), channel: 'whatsapp', to: '07700 900211', template: 'booking_confirmed', by: 'System', status: 'delivered',
      body: 'Hi Hannah, your leak detection visit is booked for today at 08:30. Our engineer Dan Whitfield will call ahead. Job ref LD-2026-0141 - HUBB Group.' },
    { id: 'mg2', job_id: 'j3', division_id: 'leak', at: ts(-1, '13:21'), channel: 'email', to: 'r.vaughn@example.com', template: 'invoice', by: 'System', status: 'delivered',
      subject: 'Your HUBB Group invoice INV-LD-0230', body: 'Hi Rupert,\n\nThanks for having us out today. Your invoice INV-LD-0230 for £835.08 is attached, and you can pay securely here: https://pay.hubb/inv-ld-0230\n\nYour Leak Detection Report will be emailed to you automatically as soon as payment is received.\n\nHUBB Group Maintenance Ltd' },
    { id: 'mg3', job_id: 'j4', division_id: 'leak', at: ts(-3, '12:11'), channel: 'email', to: 'claims@claremont-la.co.uk', template: 'invoice', by: 'System', status: 'delivered',
      subject: 'Your HUBB Group invoice INV-LD-0229', body: 'Hi,\n\nYour invoice INV-LD-0229 for £264.00 is attached…' },
    { id: 'mg4', job_id: 'j4', division_id: 'leak', at: ts(-2, '09:40'), channel: 'email', to: 'claims@claremont-la.co.uk', template: 'report', by: 'System', status: 'delivered',
      subject: 'Your Leak Detection Report - LD-2026-0139', body: 'Hi,\n\nThank you for your payment. Your Leak Detection Report for 31 Hadleigh Road, Ipswich is attached…' },
  ]

  // Photos taken on the report (data URLs in the prototype; storage paths for real).
  const photos = []

  const activity = [
    { id: 'a1', job_id: 'j1', division_id: 'leak', at: ts(-1, '16:05'), who: 'GHL', what: 'Booked in GHL for today, 08:30 - synced to the platform' },
    { id: 'a2', job_id: 'j1', division_id: 'leak', at: ts(-1, '16:12'), who: 'Keira Lamb', what: 'Assigned Dan Whitfield' },
    { id: 'a3', job_id: 'j1', division_id: 'leak', at: ts(0, '08:34'), who: 'Dan Whitfield', what: 'On site' },
    { id: 'a4', job_id: 'j3', division_id: 'leak', at: ts(-1, '13:20'), who: 'Dan Whitfield', what: 'Report submitted - leak found' },
    { id: 'a4b', job_id: 'j3', division_id: 'leak', at: ts(-1, '13:21'), who: 'System', what: 'Invoice INV-LD-0230 raised in Xero (HUBB Group Maintenance Ltd) and payment link sent - automatic' },
    { id: 'a4c', job_id: 'j4', division_id: 'leak', at: ts(-2, '09:40'), who: 'Stripe', what: 'Payment received for INV-LD-0229' },
    { id: 'a4d', job_id: 'j4', division_id: 'leak', at: ts(-2, '09:40'), who: 'System', what: 'Report emailed to claims@claremont-la.co.uk - automatic on payment' },
    { id: 'a4e', job_id: 'j4', division_id: 'leak', at: ts(-2, '09:40'), who: 'System', what: "Ryan Hale's £99.00 for this job released for the next pay run" },
    { id: 'a5', job_id: 'j7', division_id: 'leak', at: ts(0, '07:42'), who: 'GHL', what: 'Booked in GHL for today, 15:30 - synced to the platform' },
  ]

  return {
    divisions, people, members, jobs, reports, invoices, rates, integrations, activity, time_entries, materials, pay_items, messages, photos, visits: [],
    counters: { leak: 144, care: 90, invoice: 231 },
    seeded_on: T,
  }
}

// Used by "Simulate a GHL booking" - what the webhook will deliver.
export const INCOMING = [
  { customer_name: 'Priya Natarajan', customer_phone: '07700 900331', customer_email: 'priya.n@example.com', address: '9 Kings Road, Halstead', postcode: 'CO9 1HB', source: 'Google Ads', priority: 'urgent', reported: 'Boiler losing pressure every night, no visible drip.' },
  { customer_name: 'Westgate Lettings', customer_phone: '01206 900440', customer_email: 'repairs@westgatelettings.co.uk', address: '22b Crouch Street, Colchester', postcode: 'CO3 3HH', source: 'Letting agent', priority: 'standard', reported: 'Tenant reports damp carpet in the hallway. No obvious source.' },
  { customer_name: 'Alan Hartley', customer_phone: '07700 900332', customer_email: 'a.hartley@example.co.uk', address: '3 Mill Field, Kelvedon', postcode: 'CO5 9NE', source: 'Google Ads', priority: 'emergency', reported: 'Water coming through the kitchen light fitting.' },
  { customer_name: 'Sentinel Claims', customer_phone: '0203 900 7781', customer_email: 'desk@sentinelclaims.co.uk', address: '14 Abbey Gate, Bury St Edmunds', postcode: 'IP33 1NQ', source: 'Loss adjuster', priority: 'standard', reported: 'Locate and report. Claim ref SC-20417. No repair without authority.' },
]

export const PROVIDERS = {
  xero: { label: 'Xero', blurb: 'Invoices go into this division’s own accounting org.' },
  ghl: { label: 'GoHighLevel', blurb: 'The sales pipeline. Jobs mirror back to this sub-account.' },
  stripe: { label: 'Stripe', blurb: 'Card payments into this division’s own account.' },
  whatsapp: { label: 'WhatsApp', blurb: 'Customer messages, sent through this division’s GHL.' },
  email: { label: 'Email (Gmail)', blurb: 'The mailbox invoices, reports and reminders are sent from.' },
}
