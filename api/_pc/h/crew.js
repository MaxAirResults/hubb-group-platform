import { admin, requireUser } from '../lib/supabaseAdmin.js'

// What the remedial works crew needs from the survey, and a way to ask the office.
//   GET  ?jobId=<works job>            → survey summary, plan from the order form, photos and sketches (signed), handover state
//   POST { jobId, kind, text }          → a To do for the office (materials | question | problem), owner notified
const BUCKET = 'survey-files'
const KINDS = { materials: 'Materials needed', question: 'Question from site', problem: 'Problem on site', extra: 'Customer asked for extra work' }
export default async function handler(req, res) {
  try {
    const { user, profile } = await requireUser(req.headers.authorization)
    const sb = admin()
    const jobId = req.method === 'GET' ? req.query.jobId : req.body?.jobId
    if (!jobId) return res.status(400).json({ error: 'jobId is required' })
    const { data: wj } = await sb.from('jobs').select('*').eq('id', jobId).single()
    if (!wj) return res.status(404).json({ error: 'Job not found' })
    const staff = ['admin', 'owner', 'manager'].includes(profile?.role) || profile?.is_group_owner
    const onJob = wj.assigned_to === user.id || wj.helper_id === user.id
    if (!staff && !onJob) {
      const { data: v } = await sb.from('visits').select('id').eq('job_id', jobId).or(`profile_id.eq.${user.id},helper_id.eq.${user.id}`).limit(1)
      if (!v?.length) return res.status(403).json({ error: 'Not your job' })
    }

    if (req.method === 'GET') {
      if (!wj.pc_job_id) return res.status(200).json({ survey: null })
      const [{ data: sj }, { data: sd }, { data: photos }, { data: orders }] = await Promise.all([
        sb.from('survey_jobs').select('job_number, customer_name, customer_phone, property_address, property_postcode, customer_type, assigned_surveyor_id').eq('id', wj.pc_job_id).maybeSingle(),
        sb.from('survey_data').select('primary_cause, summary_findings, sheet, room_readings').eq('job_id', wj.pc_job_id).maybeSingle(),
        sb.from('survey_photos').select('room_name, photo_url, caption, uploaded_at').eq('job_id', wj.pc_job_id).order('uploaded_at'),
        sb.from('quote_orders').select('est_start, est_days, notes, guarantee, start_early, works_address').eq('job_id', wj.pc_job_id).order('created_at', { ascending: false }).limit(1),
      ])
      const { data: surveyor } = sj?.assigned_surveyor_id ? await sb.from('pc_profiles').select('full_name').eq('id', sj.assigned_surveyor_id).maybeSingle() : { data: null }
      const paths = (photos || []).map((p) => p.photo_url)
      const { data: signed } = paths.length ? await sb.storage.from(BUCKET).createSignedUrls(paths, 3600, { transform: { width: 1200, quality: 72 } }) : { data: [] }
      const urlFor = Object.fromEntries((signed || []).map((s) => [s.path, s.signedUrl]))
      const { data: thumbs } = paths.length ? await sb.storage.from(BUCKET).createSignedUrls(paths, 3600, { transform: { width: 400, quality: 55 } }) : { data: [] }
      const thumbFor = Object.fromEntries((thumbs || []).map((s) => [s.path, s.signedUrl]))
      const sheet = sd?.sheet || {}
      return res.status(200).json({
        survey: {
          number: sj?.job_number, surveyor: surveyor?.full_name || null, customer_type: sj?.customer_type || null, customer_phone: sj?.customer_phone || null,
          cause: sd?.primary_cause || null, findings: sd?.summary_findings || null, recommend: sheet.recommend || null,
          rooms: (sd?.room_readings || []).map((r) => ({ name: r.name, notes: r.notes, reading: r.moisture_reading })),
          order: orders?.[0] ? { start: orders[0].est_start, days: orders[0].est_days, notes: orders[0].notes, guarantee: orders[0].guarantee || [], start_early: orders[0].start_early, works_address: orders[0].works_address } : null,
          photos: (photos || []).map((p) => ({ room: p.room_name, caption: p.caption, url: urlFor[p.photo_url], thumb: thumbFor[p.photo_url] || urlFor[p.photo_url], sketch: /sketch/i.test(p.room_name || '') })),
          handover: wj.handover || {},
        },
      })
    }

    if (req.method === 'POST') {
      const { kind = 'question', text = '' } = req.body || {}
      if (!text.trim()) return res.status(400).json({ error: 'Say what you need' })
      const label = KINDS[kind] || KINDS.question
      const { data: task, error } = await sb.from('tasks').insert({ division_id: wj.division_id, title: `${label}: ${text.trim()}`.slice(0, 200), customer_name: wj.customer_name, job_kind: 'works', job_id: wj.id, assigned_to: wj.owner_id || null, created_by: user.id, due: new Date().toISOString().slice(0, 10) }).select('id').single()
      if (error) return res.status(400).json({ error: error.message })
      await sb.from('activity').insert({ job_id: wj.id, division_id: wj.division_id, actor_id: user.id, what: `${label} (from site): ${text.trim()}`.slice(0, 500) })
      const to = [wj.owner_id, ...((await sb.from('division_members').select('profile_id').eq('division_id', wj.division_id).in('role', ['admin', 'manager'])).data || []).map((m) => m.profile_id)].filter(Boolean)
      if (to.length) await sb.from('notifications').insert([...new Set(to)].map((u) => ({ user_id: u, job_id: null, type: 'crew', message: `🔧 ${wj.customer_name}: ${label.toLowerCase()} - ${text.trim().slice(0, 120)} (${profile?.full_name || 'crew'})` })))
      return res.status(200).json({ ok: true, taskId: task.id })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
