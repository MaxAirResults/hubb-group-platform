// Internal messages to the team (engineers, the office) - plain text, built
// the same way on the server and in the app. Nothing customer-facing here.
// Set PUBLIC_APP_URL in Vercel once app.hubbgroupltd.co.uk is live; links in emails and pushes use it.
export const APP_URL = process.env.PUBLIC_APP_URL || 'https://hubb-group-platform.vercel.app'

const when = (job) => {
  if (!job?.scheduled_date) return 'date TBC'
  const today = new Date().toISOString().slice(0, 10)
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  const day = job.scheduled_date === today ? 'today' : job.scheduled_date === tomorrow ? 'tomorrow'
    : new Date(`${job.scheduled_date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  return `${day}${job.scheduled_time ? ` ${job.scheduled_time}` : ''}`
}
const trim = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

// kind: assigned | second | return | moved | cancelled
export function engineerMessage(kind, { job, division, mate }) {
  const link = `${APP_URL}/field/job/${job.id}`
  const where = `${job.customer_name}, ${job.address}${job.postcode && !String(job.address || '').includes(job.postcode) ? `, ${job.postcode}` : ''}`
  const lead = mate ? ` with ${mate.split(' ')[0]}` : ''
  const head = {
    assigned: `New job ${when(job)}`,
    second: `Second engineer${lead} ${when(job)}`,
    return: `Return visit ${when(job)}`,
    moved: `Job moved to ${when(job)}`,
    cancelled: `Cancelled: ${job.customer_name}`,
  }[kind] || `Job ${when(job)}`
  const detail = kind === 'cancelled' ? `${job.job_number} on ${when(job)} is off. Nothing to do.` : trim(job.reported, 180) || 'No job description yet - the office will add it.'
  const subject = `${head} - ${job.customer_name}, ${job.postcode || ''}`.trim()
  const body = [`${head}`, '', where, kind === 'cancelled' ? '' : `Job ${job.job_number}${lead}`, '', detail, '', kind === 'cancelled' ? '' : `Open it: ${link}`].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').trim()
  const sms = kind === 'cancelled'
    ? `HUBB: ${job.customer_name} ${when(job)} is CANCELLED (${job.job_number}).`
    : `HUBB: ${head}${lead} - ${where}. ${trim(job.reported, 90)} ${link}`
  return { subject, body, sms: trim(sms, 300), division }
}

// UK mobile to E.164 for GHL: "07700 900123" -> "+447700900123"
export function e164(phone) {
  const d = String(phone || '').replace(/[^\d+]/g, '')
  if (!d) return null
  if (d.startsWith('+')) return d
  if (d.startsWith('00')) return `+${d.slice(2)}`
  if (d.startsWith('0')) return `+44${d.slice(1)}`
  if (d.startsWith('44')) return `+${d}`
  return `+44${d}`
}
