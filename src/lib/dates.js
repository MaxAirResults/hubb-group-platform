// Small date helpers. Everything in the app is a plain 'YYYY-MM-DD' string
// (that is what a Postgres `date` column round-trips as) or an ISO timestamp.

export const todayISO = () => toISO(new Date())

export function toISO(d) {
  const z = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}

export function addDays(iso, n) {
  const d = iso ? new Date(`${iso}T00:00:00`) : new Date()
  d.setDate(d.getDate() + n)
  return toISO(d)
}

export function fmtDate(iso, opts = { day: 'numeric', month: 'short' }) {
  if (!iso) return ''
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', opts)
}

export function fmtDay(iso) {
  if (!iso) return ''
  if (iso === todayISO()) return 'Today'
  if (iso === addDays(todayISO(), 1)) return 'Tomorrow'
  if (iso === addDays(todayISO(), -1)) return 'Yesterday'
  return fmtDate(iso, { weekday: 'short', day: 'numeric', month: 'short' })
}

export function fmtWhen(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const day = fmtDay(toISO(d))
  return `${day}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

// ── weeks (Monday start, for timesheets) ────────────────────────────
export function weekStart(iso) {
  const d = new Date(`${iso || todayISO()}T00:00:00`)
  const day = (d.getDay() + 6) % 7 // Mon = 0
  d.setDate(d.getDate() - day)
  return toISO(d)
}

export const weekDays = (monday) => Array.from({ length: 7 }, (_, i) => addDays(monday, i))

export function fmtWeek(monday) {
  const end = addDays(monday, 6)
  return `${fmtDate(monday)} - ${fmtDate(end)}`
}

export const nowHHMM = () => new Date().toTimeString().slice(0, 5)

// Hours between two 'HH:MM' strings on the same day, to the nearest quarter.
export function hoursBetween(start, end) {
  if (!start || !end) return 0
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  const h = (eh * 60 + em - (sh * 60 + sm)) / 60
  // HUBB bills to the half hour, rounded up
  return Math.max(0, Math.ceil(h * 2 - 1e-9) / 2)
}

// ── pay months ──────────────────────────────────────────────────────
// Engineers are paid on the 16th for the previous calendar month; every
// report for that month must be submitted by the 1st.
export const monthStart = (iso) => (iso || todayISO()).slice(0, 7) + '-01'
export function monthEnd(iso) {
  const [y, m] = monthStart(iso).split('-').map(Number)
  return toISO(new Date(y, m, 0))
}
export function addMonths(iso, n) {
  const [y, m] = monthStart(iso).split('-').map(Number)
  return toISO(new Date(y, m - 1 + n, 1))
}
export const fmtMonth = (iso) => new Date(`${monthStart(iso)}T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
export const payCutoff = (iso) => addMonths(iso, 1) // 1st of the next month
export function payRunDate(iso) {
  const [y, m] = addMonths(iso, 1).split('-').map(Number)
  return toISO(new Date(y, m - 1, 16))
}
export const fmtLong = (iso) => fmtDate(iso, { day: 'numeric', month: 'long' })
