// Price list + quote maths for the on-site generator. All arithmetic is in
// whole pence; the database columns hold pounds to 2dp, which is the same
// number written differently.

export const UNITS = [
  { value: 'each', label: 'each', short: 'each', plural: 'items' },
  { value: 'room', label: 'per room', short: 'room', plural: 'rooms' },
  { value: 'm', label: 'per metre', short: 'm', plural: 'metres' },
  { value: 'm2', label: 'per m²', short: 'm²', plural: 'm²' },
  { value: 'day', label: 'per day', short: 'day', plural: 'days' },
  { value: 'week', label: 'per week', short: 'week', plural: 'weeks' },
  { value: 'hr', label: 'per hour', short: 'hr', plural: 'hours' },
  { value: 'fixed', label: 'fixed price', short: 'fixed', plural: '' },
  { value: 'item', label: 'each', short: 'each', plural: 'items' },
]
export const unitPlural = (u) => UNITS.find((x) => x.value === u)?.plural ?? u
export const unitLabel = (u) => UNITS.find((x) => x.value === u)?.label || u || ''
export const unitShort = (u) => UNITS.find((x) => x.value === u)?.short || u || ''

export const GROUPS = [
  { key: 'cause', label: 'Fixes the cause', hint: 'The work that stops the damp or mould coming back' },
  { key: 'making_good', label: 'Making good', hint: 'Plastering, decorating, putting things back' },
]

// EPSILON nudge: 1.005 is stored as 1.00499999…, and must round up like the database does.
export const toPence = (pounds) => Math.round(((Number(pounds) || 0) + Number.EPSILON) * 100)
export const fromPence = (p) => (Number(p) || 0) / 100
export const gbp = (pounds) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(Number(pounds) || 0)
export const gbpP = (pence) => gbp(fromPence(pence))

// The sheet's maths: PRICE covers covers_qty, then EACH EXTRA per unit over.
// Plain items: quantity × price, never less than the minimum charge.
export function lineTotalPence(line) {
  const qty = Number(line.quantity) || 0
  if (line.covers_qty != null && line.covers_qty !== '') {
    const over = Math.max(0, qty - Number(line.covers_qty))
    return toPence(line.unit_price) + Math.round(over * toPence(line.extra_price))
  }
  const raw = Math.round(qty * toPence(line.unit_price))
  return Math.max(raw, toPence(line.min_charge))
}
export const incVat = (ex, rate = 20) => Math.round((Number(ex) || 0) * (100 + Number(rate)) ) / 100
export const gbpInc = (ex, rate = 20) => gbp(incVat(ex, rate))
// How the sheet describes an item: "£1,314 · covers first room · then £654 per room"
export function sheetPrice(item) {
  if (item.unit_price == null) return { price: item.sheet_note && /call/i.test(item.sheet_note) ? 'Call office' : item.sheet_note && /cost/i.test(item.sheet_note) ? 'At cost' : 'No price yet', covers: '', extra: '' }
  const price = gbpInc(item.unit_price, item.vat_rate)
  if (item.covers_qty != null) {
    const covers = Number(item.covers_qty) === 1 && item.unit === 'room' ? 'First room' : Number(item.covers_qty) === 1 && item.unit === 'hr' ? 'First hour' : `Up to ${Number(item.covers_qty)} ${unitPlural(item.unit)}`
    return { price, covers, extra: item.extra_price != null ? `${gbpInc(item.extra_price, item.vat_rate)} per ${unitShort(item.unit)}` : '' }
  }
  if (item.unit === 'fixed') return { price, covers: 'Fixed price', extra: '' }
  return { price: `${price} ${unitLabel(item.unit)}`, covers: item.min_charge ? `min ${gbpInc(item.min_charge, item.vat_rate)}` : '', extra: '' }
}
// What a line comes to, in words, inc VAT
export function lineMaths(line) {
  const qty = Number(line.quantity) || 0
  if (line.covers_qty != null && line.covers_qty !== '') {
    const over = Math.max(0, qty - Number(line.covers_qty))
    return `${gbpInc(line.unit_price, line.vat_rate)} covers ${Number(line.covers_qty)} ${unitPlural(line.unit)}${over ? ` + ${over} extra × ${gbpInc(line.extra_price, line.vat_rate)}` : ''}`
  }
  if (line.unit === 'fixed') return `${gbpInc(line.unit_price, line.vat_rate)} fixed`
  return `${qty} ${unitPlural(line.unit)} × ${gbpInc(line.unit_price, line.vat_rate)}${line.min_charge ? ` (min ${gbpInc(line.min_charge, line.vat_rate)})` : ''}`
}

// VAT per line, rounded half up to the penny, then summed - matches the database.
// Totals in pence. discountPence comes off the lines total; VAT follows the net figure.
export function totalsPence(lines, depositPct = 20, discountPence = 0) {
  let gross = 0, vatGross = 0
  for (const l of lines) {
    const lt = lineTotalPence(l)
    gross += lt
    vatGross += Math.round((lt * (Number(l.vat_rate ?? 20))) / 100)
  }
  const discount = Math.min(Math.max(0, Math.round(discountPence || 0)), gross)
  const subtotal = gross - discount
  const vat = gross > 0 ? Math.round(vatGross * subtotal / gross) : 0
  const total = subtotal + vat
  const deposit = Math.round((total * (Number(depositPct) || 0)) / 100)
  return { gross, discount, subtotal, vat, total, deposit, balance: total - deposit }
}

export const QUOTE_STATUS = {
  draft: { label: 'Draft', cls: 'bg-white/15 text-white' },
  awaiting_approval: { label: 'Awaiting approval', cls: 'bg-status-pending text-white' },
  approved: { label: 'Approved', cls: 'bg-status-approved text-white' },
  sent: { label: 'Sent', cls: 'bg-status-sent text-white' },
  accepted: { label: 'Accepted', cls: 'bg-status-accepted text-white' },
  declined: { label: 'Declined', cls: 'bg-status-declined text-white' },
  expired: { label: 'Expired', cls: 'bg-neutral-500 text-white' },
}
// 'expired' is a sent quote past its valid-until date; it is not stored.
export function quoteStatus(q) {
  if (!q) return 'draft'
  if (q.status === 'sent' && q.valid_until && q.valid_until < new Date().toISOString().slice(0, 10)) return 'expired'
  return q.status || 'draft'
}

// ── Offline: keep the price list and the draft on the phone ─────────────
const CACHE = 'pc.pricelist.v1'
export function cachePriceList(data) { try { localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), ...data })) } catch { /* full or private mode */ } }
export function cachedPriceList() { try { return JSON.parse(localStorage.getItem(CACHE) || 'null') } catch { return null } }

// The draft itself (job, quote, lines), per job, so it opens with no signal.
const DRAFT = 'pc.quote.draft.'
export function cacheDraft(jobId, data) { try { localStorage.setItem(DRAFT + jobId, JSON.stringify({ at: Date.now(), ...data })) } catch { /* ignore */ } }
export function cachedDraft(jobId) { try { return JSON.parse(localStorage.getItem(DRAFT + jobId) || 'null') } catch { return null } }

// Writes that failed while offline wait here and replay when the signal is back.
const QUEUE = 'pc.quote.pending.v1'
export function pendingOps() { try { return JSON.parse(localStorage.getItem(QUEUE) || '[]') } catch { return [] } }
export function queueOp(op) { const q = pendingOps(); q.push({ ...op, at: Date.now() }); try { localStorage.setItem(QUEUE, JSON.stringify(q)) } catch { /* ignore */ } }
export async function flushOps(supabase) {
  const q = pendingOps(); if (!q.length) return 0
  const left = []
  for (const op of q) {
    try {
      let r
      if (op.op === 'upsert') r = await supabase.from(op.table).upsert(op.row, { onConflict: op.key || 'id' })
      else if (op.op === 'update') r = await supabase.from(op.table).update(op.row).eq(op.col, op.val)
      else if (op.op === 'delete') r = await supabase.from(op.table).delete().eq('id', op.id)
      if (r?.error) throw r.error
    } catch (e) {
      // a rule violation (not a network fault) is dropped: the phone's copy was never valid
      if (!/fetch|network|Failed to fetch|offline/i.test(e.message || '')) continue
      left.push(op)
    }
  }
  try { localStorage.setItem(QUEUE, JSON.stringify(left)) } catch { /* ignore */ }
  return q.length - left.length
}
export const isNetworkError = (e) => /fetch|network|offline|load failed/i.test(e?.message || '')

// CSV for the price list (import + export). Columns match docs/price-list/README.md.
export const CSV_COLUMNS = ['category', 'code', 'name', 'description', 'unit', 'price_ex_vat', 'covers_qty', 'extra_ex_vat', 'vat_rate', 'minimum_charge', 'lowest_price_ex_vat', 'lowest_extra_ex_vat', 'included', 'not_included', 'guarantee', 'cost_price', 'notes', 'active']
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false
  const s = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n') // Excel adds a byte-order mark
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ''))
  const keys = (head || []).map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'))
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])))
}
export function toCsv(rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return [CSV_COLUMNS.join(','), ...rows.map((r) => CSV_COLUMNS.map((c) => esc(r[c])).join(','))].join('\n')
}
const UNIT_IN = { each: 'each', item: 'each', room: 'room', 'per room': 'room', 'linear metre': 'm', 'linear meter': 'm', metre: 'm', m: 'm', lm: 'm', 'square metre': 'm2', 'square meter': 'm2', m2: 'm2', 'm²': 'm2', sqm: 'm2', day: 'day', week: 'week', fixed: 'fixed', 'fixed price': 'fixed', hr: 'hr', hour: 'hr' }
export const unitIn = (u) => UNIT_IN[String(u || '').trim().toLowerCase()] || null
export const slugify = (s) => String(s || '').trim().toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
