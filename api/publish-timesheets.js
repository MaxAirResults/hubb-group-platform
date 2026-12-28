import { admin } from './_lib/supabaseAdmin.js'
import { alertOwner } from './_lib/jobs.js'
import { publishMonth } from './timesheets.js'
import { monthLabel } from './_lib/timesheet.js'
import { APP_URL } from './_lib/notify.js'

export const maxDuration = 60

// On the 1st of every month: publish last month's timesheets for every
// division, then tell the owner(s) to check and send them. ?month=YYYY-MM-01
// publishes a given month instead; ?dry=1 only reports.
//   GET /api/publish-timesheets?secret=<CRON_SECRET>
export default async function handler(req, res) {
  const ok = process.env.CRON_SECRET && (req.query?.secret === process.env.CRON_SECRET || req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`)
  if (!ok) return res.status(401).json({ error: 'Unauthorised' })
  const sb = admin()
  const now = new Date()
  const month = /^\d{4}-\d{2}-01$/.test(req.query?.month || '') ? req.query.month : new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 10)
  const { data: divisions } = await sb.from('divisions').select('id, name').eq('active', true)
  const out = []
  for (const d of divisions || []) {
    try {
      const r = req.query?.dry ? { dry: true } : await publishMonth(sb, d.id, month)
      out.push({ division: d.name, ...r })
      if (!req.query?.dry && r.published) await alertOwner(d.id, `${monthLabel(month)} timesheets published - ${d.name}`, `${r.published} timesheet${r.published === 1 ? '' : 's'} for ${monthLabel(month)} ${r.published === 1 ? 'is' : 'are'} ready in ${d.name}.\n\nCheck the hours, fix anything that is wrong, then send them to the engineers to confirm: ${APP_URL}/office/timesheets`)
    } catch (e) { out.push({ division: d.name, error: e.message }) }
  }
  return res.status(200).json({ ok: true, month, results: out })
}
