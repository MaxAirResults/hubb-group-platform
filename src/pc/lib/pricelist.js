// Price list + quote maths for the on-site generator. All arithmetic is in
// whole pence; the database columns hold pounds to 2dp, which is the same
// number written differently.

export const UNITS = [
  { value: 'each', label: 'each', short: 'each' },
  { value: 'm', label: 'per linear metre', short: 'm' },
  { value: 'm2', label: 'per square metre', short: 'm²' },
  { value: 'day', label: 'per day', short: 'day' },
  { value: 'fixed', label: 'fixed price', short: 'fixed' },
  { value: 'hr', label: 'per hour', short: 'hr' },
  { value: 'item', label: 'each', short: 'each' },
]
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

// A line never totals less than its minimum charge.
export function lineTotalPence(line) {
  const qty = Number(line.quantity) || 0
  const raw = Math.round(qty * toPence(line.unit_price))
  return Math.max(raw, toPence(line.min_charge))
}

// VAT per line, rounded half up to the penny, then summed - matches the database.
export function totalsPence(lines, depositPct = 20) {
  let subtotal = 0, vat = 0
  for (const l of lines) {
    const lt = lineTotalPence(l)
    subtotal += lt
    vat += Math.round((lt * (Number(l.vat_rate ?? 20))) / 100)
  }
  const total = subtotal + vat
  const deposit = Math.round((total * (Number(depositPct) || 0)) / 100)
  return { subtotal, vat, total, deposit, balance: total - deposit }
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
export const CSV_COLUMNS = ['category', 'code', 'name', 'description', 'unit', 'price_ex_vat', 'vat_rate', 'minimum_charge', 'included', 'not_included', 'guarantee', 'cost_price', 'notes', 'active']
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
const UNIT_IN = { each: 'each', item: 'each', 'linear metre': 'm', 'linear meter': 'm', m: 'm', lm: 'm', 'square metre': 'm2', 'square meter': 'm2', m2: 'm2', 'm²': 'm2', sqm: 'm2', day: 'day', fixed: 'fixed', hr: 'hr', hour: 'hr' }
export const unitIn = (u) => UNIT_IN[String(u || '').trim().toLowerCase()] || null
export const slugify = (s) => String(s || '').trim().toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
