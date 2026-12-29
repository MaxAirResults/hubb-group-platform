// The paper Survey Sheet, as options. Kept in one place so the form and the PDF agree.
export const CUSTOMER_TYPES = [['homeowner', 'Homeowner'], ['landlord', 'Landlord'], ['tenant', 'Tenant'], ['other', 'Other']]
export const PROPERTY_TYPES = [['house', 'House'], ['bungalow', 'Bungalow'], ['flat', 'Flat'], ['other', 'Other']]
export const BUILT = [['pre_1920', 'Pre 1920'], ['1920_1945', '1920 to 1945'], ['1946_1980', '1946 to 1980'], ['post_1980', 'Post 1980']]
export const WALLS = [['solid', 'Solid'], ['cavity', 'Cavity'], ['timber_frame', 'Timber frame']]
export const NOTICED = [['damp_patches', 'Damp patches'], ['mould', 'Mould'], ['condensation', 'Condensation'], ['musty_smell', 'Musty smell'], ['rot_woodworm', 'Rot or woodworm'], ['cold_loft', 'Cold or damp loft'], ['spray_foam', 'Spray foam in loft'], ['leak', 'Leak or water damage']]
export const CHECKS = [['moisture_meter', 'Moisture meter'], ['thermal_camera', 'Thermal camera'], ['outside_walls', 'Outside walls'], ['gutters', 'Gutters and downpipes'], ['ground_dpc', 'Ground levels and DPC'], ['loft', 'Loft'], ['floor_timbers', 'Floor timbers'], ['fans_vents', 'Extractor fans and vents']]
export const CAUSES = [['condensation', 'Condensation and ventilation'], ['rising_damp', 'Rising damp'], ['penetrating_damp', 'Penetrating damp'], ['plumbing_leak', 'Plumbing leak'], ['gutters_roof', 'Gutters or roof'], ['timber_decay', 'Timber decay'], ['insulation', 'Insulation'], ['spray_foam', 'Spray foam']]
export const OUTCOMES = [['no_works', 'No works needed'], ['works', 'Works recommended, as above'], ['report', 'Written report recommended (paid survey)'], ['leak', 'Refer to leak detection']]
export const NEXT_STEPS = [['price_today', 'Price given today'], ['quote_office', 'Quote to follow from the office'], ['thinking', 'Customer is thinking it over']]
export const SEVERITY = [['L', 'Low'], ['M', 'Medium'], ['H', 'High']]
export const labelOf = (opts, v) => opts.find((o) => o[0] === v)?.[1] || v || ''
export const labelsOf = (opts, arr = []) => opts.filter((o) => arr.includes(o[0])).map((o) => o[1])
