import { admin, requireUser, canManage } from './_lib/supabaseAdmin.js'

// Office removes a job from the system for good: a wrong booking, a duplicate,
// a test. Only a cancelled / lost job with no paid invoice, and only by the
// group owner or an admin of the job's division. Child rows (visits, time,
// materials, photos, invoices, pay, messages, activity, notes) cascade; the
// job's files in storage are removed too.
//   POST /api/delete-job  { job_id }
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const { job_id } = req.body || {}
  if (!job_id) return res.status(400).json({ error: 'job_id is required' })

  const sb = admin()
  const { data: job } = await sb.from('jobs').select('id, job_number, division_id, status, customer_name').eq('id', job_id).maybeSingle()
  if (!job) return res.status(404).json({ error: 'Job not found' })
  if (!canManage(caller, job.division_id)) return res.status(403).json({ error: 'Only the group owner or a division admin can remove a job' })
  if (!['cancelled', 'lost'].includes(job.status)) return res.status(400).json({ error: 'Cancel the job first, then remove it' })
  const { data: paid } = await sb.from('invoices').select('id').eq('job_id', job_id).eq('status', 'paid').limit(1)
  if (paid?.length) return res.status(400).json({ error: 'This job has a paid invoice, so it stays on record' })

  try {
    const { data: files } = await sb.storage.from('hubb-files').list(`${job.division_id}/${job_id}`, { limit: 1000 })
    if (files?.length) await sb.storage.from('hubb-files').remove(files.map((f) => `${job.division_id}/${job_id}/${f.name}`))
    const { error } = await sb.from('jobs').delete().eq('id', job_id)
    if (error) throw error
    console.log(`job ${job.job_number} (${job.customer_name}) removed by ${caller.profile?.full_name || caller.user.id}`)
    return res.status(200).json({ ok: true, removed: job.job_number })
  } catch (e) {
    console.error('delete-job', e)
    return res.status(500).json({ error: e.message })
  }
}
