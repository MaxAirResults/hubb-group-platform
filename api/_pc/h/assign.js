import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { mirrorJob } from '../lib/ghlMirror.js'
import { ghlUserIdForProfile, assignAppointment } from '../lib/ghlUsers.js'

// The office assigns a surveyor in the app; GHL follows (card owner + appointment user).
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const profile = await requireStaff(req.headers.authorization)
    const { jobId, surveyorId } = req.body || {}
    if (!jobId) return res.status(400).json({ error: 'jobId is required' })
    const sb = admin()
    const { data: job } = await sb.from('survey_jobs').select('*').eq('id', jobId).single()
    if (!job) return res.status(404).json({ error: 'Job not found' })
    const patch = { assigned_surveyor_id: surveyorId || null, updated_at: new Date().toISOString() }
    const { error } = await sb.from('survey_jobs').update(patch).eq('id', jobId)
    if (error) return res.status(400).json({ error: error.message })
    const { data: who } = surveyorId ? await sb.from('pc_profiles').select('full_name').eq('id', surveyorId).maybeSingle() : { data: null }
    const ghlUser = await ghlUserIdForProfile(surveyorId)
    const appt = await assignAppointment(job.ghl_appointment_id, ghlUser)
    const card = await mirrorJob({ ...job, ...patch })
    await sb.from('audit_log').insert({ job_id: jobId, user_id: profile.id, action: 'assigned', detail: `Assigned to ${who?.full_name || 'unassigned'}${appt.ok ? ' · GHL calendar updated' : ''}${card.ok ? ' · GHL card updated' : ''}`.slice(0, 200) })
    return res.status(200).json({ ok: true, appointment: appt, card })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
