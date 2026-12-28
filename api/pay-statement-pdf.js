import { requireUser } from './_lib/supabaseAdmin.js'
import { buildPayStatementPdf } from './_lib/pdf/build.js'

export const maxDuration = 30

// GET /api/pay-statement-pdf?division=<id>&profile=<id>&month=YYYY-MM-01
// Office of the division, or the engineer for their own statement.
export default async function handler(req, res) {
  const { division, profile, month } = req.query || {}
  if (!division || !profile || !/^\d{4}-\d{2}-01$/.test(month || '')) return res.status(400).json({ error: 'division, profile and month (YYYY-MM-01) are required' })
  let caller
  try { caller = await requireUser(req.headers.authorization || `Bearer ${req.query?.token || ''}`) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const staff = caller.profile?.is_group_owner || caller.memberships.some((m) => m.division_id === division && ['admin', 'manager'].includes(m.role))
  if (!staff && caller.user.id !== profile) return res.status(403).json({ error: 'Not yours' })
  try {
    const { bytes, filename } = await buildPayStatementPdf(division, profile, month)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`)
    return res.status(200).send(bytes)
  } catch (e) {
    console.error('pay-statement-pdf', e)
    return res.status(500).json({ error: e.message })
  }
}
