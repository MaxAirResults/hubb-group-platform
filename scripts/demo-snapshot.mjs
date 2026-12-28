// Snapshot the live database into the demo app's localStorage shape, so the
// demo preview (vite --mode demo, port 5175) can show real data with a
// console attached. Writes ./livestate.json (git-ignored; delete after use).
// Load it in the demo tab's console:
//   localStorage.setItem('hubb.demo.v11', await (await fetch('/livestate.json')).text())
//   localStorage.setItem('hubb.demo.profile', '<profile id>'); location.reload()
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) process.env[m[1]] ??= m[2].replace(/^"|"$/g, '') }
const SB = process.env.VITE_SUPABASE_URL, K = process.env.SUPABASE_SERVICE_ROLE_KEY
const sel = async (t) => { const r = await fetch(`${SB}/rest/v1/${t}?select=*`, { headers: { apikey: K, Authorization: `Bearer ${K}` } }); const j = await r.json(); return Array.isArray(j) ? j : [] }
const T = ['divisions','profiles','division_members','jobs','leak_reports','invoices','rate_cards','division_integration_status','activity','time_entries','materials','pay_items','messages','report_photos','notes','visits']
const [divisions, people, members, jobs, reports, invoices, rates, integrations, activity, time_entries, materials, pay_items, messages, photos, notes, visits] = await Promise.all(T.map(sel))
const num = (v) => (v == null ? null : Number(v))
const mapDivision = (d) => ({ id: d.id, slug: d.slug, name: d.name, legal_entity: d.legal_entity, accent: d.accent, vat_rate: Number(d.vat_rate), active: d.active,
  settings: { job_prefix: d.job_prefix, field_role: d.field_role, field_label: d.field_label, report_label: d.report_label, billing: d.billing, materials_markup_pct: d.materials_markup_pct == null ? null : Number(d.materials_markup_pct),
    pay: d.billing === 'time_and_materials' ? { labour_share_pct: num(d.pay_labour_share_pct), gas_share_pct: num(d.pay_gas_share_pct), materials_reimburse_pct: num(d.pay_materials_reimburse_pct) ?? 100, materials_cap: num(d.pay_materials_cap) } : null,
    company: d.company || {}, templates: d.templates || {} } })
const name = (id) => people.find((p) => p.id === id)?.full_name
const state = { ready: true, counters: {},
  divisions: divisions.map(mapDivision),
  people: people.map((p) => ({ id: p.id, full_name: p.full_name, email: p.email, phone: p.phone, is_group_owner: p.is_group_owner, active: p.active, last_division_id: p.last_division_id, pay_type: p.pay_type || 'share', day_rate: num(p.day_rate) })),
  members: members.map((m) => ({ division_id: m.division_id, profile_id: m.profile_id, role: m.role })),
  jobs: jobs.map((j) => ({ ...j, scheduled_date: j.scheduled_date || null })),
  reports: reports.map((r) => ({ ...r, by: r.submitted_by, engineer_signature: '' })),
  invoices: invoices.map((i) => ({ ...i, lines: i.lines || [] })),
  rates: rates.map((r) => ({ ...r, unit_price: num(r.unit_price), tbc: r.unit_price == null })),
  integrations: integrations.map((i) => ({ division_id: i.division_id, provider: i.provider, connected: i.connected, account: i.external_name, note: '' })),
  activity: activity.map((a) => ({ id: a.id, job_id: a.job_id, division_id: a.division_id, at: a.at, who: name(a.actor_id) || name(a.actor_label) || a.actor_label || 'System', what: a.what })),
  time_entries: time_entries.map((t) => ({ ...t, start: t.start_time, end: t.end_time, hours: num(t.hours) })),
  materials: materials.map((m) => ({ ...m, qty: Number(m.qty), unit_cost: Number(m.unit_cost) })),
  pay_items: pay_items.map((p) => ({ ...p, hours: Number(p.hours), labour: Number(p.labour), gas: Number(p.gas), materials: Number(p.materials), materials_cost: Number(p.materials_cost), total: Number(p.total) })),
  messages: messages.map((m) => ({ ...m, to: m.to_addr, by: m.by_label })),
  photos: photos.map((p) => ({ id: p.id, job_id: p.job_id, division_id: p.division_id, step: p.step, caption: p.caption, path: p.path, visit_id: p.visit_id, data: '' })),
  notes,
  visits: visits.map((v) => ({ ...v, hours: Number(v.hours), ooh_hours: Number(v.ooh_hours) || 0, helper_hours: Number(v.helper_hours) || 0, helper_ooh_hours: Number(v.helper_ooh_hours) || 0, tracer_bottles: Number(v.tracer_bottles) || 0, tracer_price: v.tracer_price == null ? null : Number(v.tracer_price) })) }
fs.writeFileSync(path.join(root, 'livestate.json'), JSON.stringify(state))
console.log('livestate.json written:', Object.fromEntries(Object.entries(state).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])))
