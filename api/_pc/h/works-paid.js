import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { onWorksPaid } from '../lib/worksDone.js'
// The office marked the final invoice paid in the app (bank transfer, card machine).
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    await requireStaff(req.headers.authorization)
    const sb = admin()
    const { data: wj } = await sb.from('jobs').select('id, pc_job_id, status').eq('id', req.body?.jobId).single()
    if (!wj?.pc_job_id) return res.status(400).json({ error: 'Not a works job from a survey' })
    return res.status(200).json(await onWorksPaid(sb, { surveyJobId: wj.pc_job_id, via: 'the office' }))
  } catch (e) { return res.status(e.status || 500).json({ error: e.message }) }
}
