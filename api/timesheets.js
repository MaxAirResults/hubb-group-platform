import { admin, requireUser, canManage } from './_lib/supabaseAdmin.js'
import { alertOwner } from './_lib/jobs.js'
import { timesheetData, timesheetEmail, monthLabel, monthEnd } from './_lib/timesheet.js'
import { APP_URL } from './_lib/notify.js'

export const maxDuration = 60

// Monthly timesheets.
//   POST { action: 'publish', division_id, month, profile_id? }  office: create the month's timesheets (everyone with time in the month, or one person)
//   POST { action: 'send', id }                                   office: email it to the engineer (again)
//   POST { action: 'confirm' | 'query', id, note? }               the engineer: it is right / something is wrong
//   POST { action: 'entry', id, start_time, end_time, note, hours? }  office: fix a time entry's clock times/note (hours only when no job sheet is behind it)
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  let caller
  try { caller = await requireUser(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
  const b = req.body || {}
  const sb = admin()
  try {
    if (b.action === 'publish') {
      if (!b.division_id || !/^\d{4}-\d{2}-01$/.test(b.month || '')) return res.status(400).json({ error: 'division_id and month (YYYY-MM-01) are required' })
      if (!canManage(caller, b.division_id)) return res.status(403).json({ error: 'Division admin only' })
      const out = await publishMonth(sb, b.division_id, b.month, b.profile_id || null)
      return res.status(200).json({ ok: true, ...out })
    }
    const { data: ts } = b.id ? await sb.from('timesheets').select('*').eq('id', b.id).maybeSingle() : { data: null }
    if (b.action === 'send') {
      if (!ts) return res.status(404).json({ error: 'Timesheet not found' })
      if (!canManage(caller, ts.division_id)) return res.status(403).json({ error: 'Division admin only' })
      const data = await timesheetData(ts.division_id, ts.profile_id, ts.month)
      if (!data.person?.email) return res.status(400).json({ error: `${data.person?.full_name || 'They'} have no email address on their account` })
      const { subject, body } = timesheetEmail(data)
      await sb.from('messages').insert({ division_id: ts.division_id, channel: 'email', template: 'timesheet', by_label: caller.profile?.full_name || 'Office', status: 'queued', to_addr: data.person.email, subject, body })
      await sb.from('timesheets').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', ts.id)
      return res.status(200).json({ ok: true })
    }
    if (b.action === 'confirm' || b.action === 'query') {
      if (!ts) return res.status(404).json({ error: 'Timesheet not found' })
      if (ts.profile_id !== caller.user.id && !canManage(caller, ts.division_id)) return res.status(403).json({ error: 'Not your timesheet' })
      const note = String(b.note || '').trim().slice(0, 600)
      if (b.action === 'query' && !note) return res.status(400).json({ error: 'Say what is wrong' })
      await sb.from('timesheets').update({ status: b.action === 'confirm' ? 'confirmed' : 'queried', answered_at: new Date().toISOString(), engineer_note: note || null }).eq('id', ts.id)
      if (b.action === 'query') {
        const { data: p } = await sb.from('profiles').select('full_name').eq('id', ts.profile_id).single()
        await alertOwner(ts.division_id, `Timesheet queried - ${p?.full_name} - ${monthLabel(ts.month)}`, `${p?.full_name} says their ${monthLabel(ts.month)} timesheet is not right:\n\n"${note}"\n\nCheck and fix it: ${APP_URL}/office/timesheets`)
      }
      return res.status(200).json({ ok: true })
    }
    if (b.action === 'entry') {
      const { data: t } = await sb.from('time_entries').select('*').eq('id', b.id).maybeSingle()
      if (!t) return res.status(404).json({ error: 'Time entry not found' })
      if (!canManage(caller, t.division_id)) return res.status(403).json({ error: 'Division admin only' })
      const patch = { start_time: b.start_time || null, end_time: b.end_time || null, note: String(b.note || '').trim().slice(0, 200) || null }
      if (!t.visit_id && b.hours != null && b.hours !== '') patch.hours = Math.max(0, Number(b.hours) || 0)
      const { error } = await sb.from('time_entries').update(patch).eq('id', t.id); if (error) throw error
      return res.status(200).json({ ok: true })
    }
    return res.status(400).json({ error: 'Unknown action' })
  } catch (e) {
    console.error('timesheets', e)
    return res.status(500).json({ error: e.message.includes('timesheets') ? `${e.message} - has migration 021 been run?` : e.message })
  }
}

// Everyone who recorded time (or a non-job day) in the division that month
// gets a timesheet; existing ones are left as they are.
export async function publishMonth(sb, division_id, month, only = null) {
  const end = monthEnd(month)
  const [{ data: entries }, { data: days }, { data: existing }] = await Promise.all([
    sb.from('time_entries').select('profile_id').eq('division_id', division_id).gte('date', month).lte('date', end).not('hours', 'is', null),
    sb.from('pay_items').select('profile_id').eq('division_id', division_id).is('job_id', null).gte('date', month).lte('date', end),
    sb.from('timesheets').select('profile_id').eq('division_id', division_id).eq('month', month),
  ])
  const have = new Set((existing || []).map((x) => x.profile_id))
  let people = [...new Set([...(entries || []), ...(days || [])].map((x) => x.profile_id))]
  if (only) people = [only]
  const rows = people.filter((p) => !have.has(p)).map((profile_id) => ({ division_id, profile_id, month, status: 'published', published_at: new Date().toISOString() }))
  if (rows.length) { const { error } = await sb.from('timesheets').insert(rows); if (error) throw error }
  return { published: rows.length, already: people.length - rows.length }
}
