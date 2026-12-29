// One customer = everyone who shares a phone number or an email address.
// Jobs and surveys are linked by either, so a second booking with a new email
// but the same mobile still lands on the same customer.
export const normPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); if (!d) return ''; return d.startsWith('44') ? '0' + d.slice(2) : d }
export const normEmail = (e) => String(e || '').trim().toLowerCase()
export const normName = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ')
// Keys a record answers to
export const idsOf = (r) => [normPhone(r.customer_phone) && `p:${normPhone(r.customer_phone)}`, normEmail(r.customer_email) && `e:${normEmail(r.customer_email)}`, !r.customer_phone && !r.customer_email && normName(r.customer_name) && `n:${normName(r.customer_name)}`].filter(Boolean)
// Group records (works jobs and survey jobs together). Returns [{ key, ids, records }]
export function groupCustomers(records) {
  const parent = new Map(); const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x) } return x }
  const union = (a, b) => { parent.set(find(a), find(b)) }
  for (const r of records) { const ids = idsOf(r); for (const id of ids) if (!parent.has(id)) parent.set(id, id); for (let i = 1; i < ids.length; i++) union(ids[0], ids[i]) }
  const groups = new Map()
  for (const r of records) {
    const ids = idsOf(r); if (!ids.length) continue
    const root = find(ids[0])
    if (!groups.has(root)) groups.set(root, { key: root, ids: new Set(), records: [] })
    const g = groups.get(root); ids.forEach((i) => g.ids.add(i)); g.records.push(r)
  }
  return [...groups.values()]
}
// The URL key for a record: its best id (phone, else email, else name). Any member id opens the same customer.
export const customerKey = (r) => idsOf(r)[0] || ''
export const findGroup = (groups, key) => groups.find((g) => g.ids.has(key) || g.key === key)
