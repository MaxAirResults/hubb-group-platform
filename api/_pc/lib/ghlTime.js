// Turn a GHL start time into an Europe/London date (YYYY-MM-DD) + time (HH:mm).
// GHL webhooks send "2026-07-10T09:00:00" with NO offset but already in London
// wall-clock, so we take those components verbatim; the calendar EVENTS API sends
// an offset ISO ("...+01:00"), which we convert through London. Shared by the
// booking webhook and the reconciler so both read dates identically.
export function parseApptDateTime(startTime) {
  if (!startTime) return { date: null, time: null }
  const s = String(startTime).trim()

  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (iso) {
    const hasTz = /[Zz]$|[+-]\d{2}:?\d{2}$/.test(s)
    if (!hasTz) return { date: `${iso[1]}-${iso[2]}-${iso[3]}`, time: `${iso[4]}:${iso[5]}` }
    return toLondon(new Date(s))
  }

  const t = s.match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/)
  if (t) {
    let h = parseInt(t[1], 10)
    const ap = (t[3] || '').toLowerCase()
    if (ap === 'pm' && h < 12) h += 12
    if (ap === 'am' && h === 12) h = 0
    return { date: null, time: `${String(h).padStart(2, '0')}:${t[2]}` }
  }

  return toLondon(new Date(s))
}

export function toLondon(d) {
  if (isNaN(d.getTime())) return { date: null, time: null }
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  return { date, time }
}
