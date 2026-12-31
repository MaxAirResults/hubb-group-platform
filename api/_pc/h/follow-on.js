import { admin, requireUser } from '../lib/supabaseAdmin.js'

// A leak engineer's report says remedial works are needed (or drying). That is a job for the
// office to pick up: a To do against the job, a notification to the office, and the GHL contact
// tagged follow-on-works so the Property Care side can see it. Called when the report is filed.
const NONE = /^\s*(none|n\/?a|no|nil|nothing|-)?\s*\.?\s*$/i
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const { user, profile } = await requireUser(req.headers.authorization)
    const { jobId } = req.body || {}
    if (!jobId) return res.status(400).json({ error: 'jobId is required' })
    const sb = admin()
    const [{ data: job }, { data: rep }] = await Promise.all([
      sb.from('jobs').select('id, job_number, division_id, customer_name, customer_phone, address, postcode, assigned_to, helper_id, ghl_contact_id').eq('id', jobId).single(),
      sb.from('leak_reports').select('remedial_required, drying_required, remedial_estimate, leak_found, location').eq('job_id', jobId).maybeSingle(),
    ])
    if (!job || !rep) return res.status(404).json({ error: 'Job or report not found' })
    const staff = ['admin', 'owner', 'manager'].includes(profile?.role) || profile?.is_group_owner
    if (!staff && job.assigned_to !== user.id && job.helper_id !== user.id) return res.status(403).json({ error: 'Not your job' })
    const remedial = String(rep.remedial_required || '').trim()
    const drying = String(rep.drying_required || '').toLowerCase() === 'yes'
    if (NONE.test(remedial) && !drying) return res.status(200).json({ ok: true, followOn: false })

    const what = [remedial && !NONE.test(remedial) ? `Remedial works: ${remedial}` : null, drying ? 'Drying required' : null, rep.remedial_estimate ? `Estimate: ${rep.remedial_estimate}` : null, rep.location ? `Leak at: ${rep.location}` : null].filter(Boolean).join(' · ')
    // one task per job; refresh it if the report is re-filed
    const { data: existing } = await sb.from('tasks').select('id').eq('job_id', jobId).ilike('title', 'Follow-on works%').is('done_at', null).limit(1)
    const title = `Follow-on works to arrange: ${what}`.slice(0, 300)
    const due = new Date(); due.setDate(due.getDate() + 1)
    if (existing?.length) await sb.from('tasks').update({ title }).eq('id', existing[0].id)
    else await sb.from('tasks').insert({ division_id: job.division_id, title, customer_name: job.customer_name, job_kind: 'works', job_id: job.id, assigned_to: null, created_by: user.id, due: due.toISOString().slice(0, 10) })
    await sb.from('activity').insert({ job_id: job.id, division_id: job.division_id, actor_id: user.id, what: `Report flags follow-on works - passed to the office. ${what}`.slice(0, 500) })
    const { data: office } = await sb.from('division_members').select('profile_id').eq('division_id', job.division_id).in('role', ['admin', 'manager'])
    const { data: owners } = await sb.from('profiles').select('id').eq('is_group_owner', true)
    const to = [...new Set([...(office || []).map((m) => m.profile_id), ...(owners || []).map((o) => o.id)])]
    if (to.length && !existing?.length) await sb.from('notifications').insert(to.map((u) => ({ user_id: u, job_id: null, type: 'follow_on', message: `🔧 ${job.customer_name} (${job.job_number}): follow-on works needed after the leak. ${remedial.slice(0, 100)}` })))
    // GHL: tag the contact so Property Care can find these
    if (job.ghl_contact_id) {
      try {
        const { ghlFor } = await import('../../_lib/ghl.js'); const g = await ghlFor(job.division_id)
        await g.addTag(job.ghl_contact_id, 'follow-on-works')
      } catch (e) { console.warn('follow-on tag', e.message) }
    }
    return res.status(200).json({ ok: true, followOn: true, task: existing?.[0]?.id || 'new' })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
