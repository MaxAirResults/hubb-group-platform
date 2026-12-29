import { admin } from './_lib/supabaseAdmin.js'
import { APP_URL } from './_lib/notify.js'
import { computeTodo } from './_lib/todo.js'

export const maxDuration = 60

// Every morning: anything in the last day that needs a person, emailed to the
// group owner(s) through each division's mailbox. Sends nothing when all is
// well. ?dry=1 returns the text without queuing it.
//   GET /api/daily-digest?secret=<CRON_SECRET>[&dry=1]
export default async function handler(req, res) {
  const ok = process.env.CRON_SECRET && (req.query?.secret === process.env.CRON_SECRET || req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`)
  if (!ok) return res.status(401).json({ error: 'Unauthorised' })
  const sb = admin()
  const now = new Date(), today = now.toISOString().slice(0, 10)
  const since = new Date(now.getTime() - 24 * 3600000).toISOString()
  const inDays = (n) => new Date(now.getTime() + n * 86400000).toISOString().slice(0, 10)
  let reminders = null
  try { const { sendWorksReminders } = await import('./_pc/lib/worksDone.js'); reminders = await sendWorksReminders(sb) } catch (e) { console.error('works reminders', e.message); reminders = { error: e.message } }
  const { data: divisions } = await sb.from('divisions').select('id, name, slug').eq('active', true)
  const { data: owners } = await sb.from('profiles').select('email').eq('is_group_owner', true).neq('active', false)
  const { data: admins } = await sb.from('division_members').select('division_id, profiles(email, active)').eq('role', 'admin')
  const { data: people } = await sb.from('profiles').select('id, full_name')
  const who = (id) => people?.find((p) => p.id === id)?.full_name || 'nobody'
  const out = []
  const perOwner = {}
  for (const d of divisions || []) {
    const lines = []
    const days = (iso) => Math.floor((now - new Date(iso)) / 86400000)
    const [{ data: failed }, { data: shouts }, { data: jobs }, { data: invoices }, { data: visits }] = await Promise.all([
      sb.from('messages').select('template, channel, to_addr, provider_id, at').eq('division_id', d.id).eq('status', 'failed').gte('at', since),
      sb.from('activity').select('job_id, what, at').eq('division_id', d.id).gte('at', since).or('what.ilike.%could not%,what.ilike.%by hand%,what.ilike.%failed%'),
      sb.from('jobs').select('id, job_number, customer_name, postcode, status, scheduled_date, scheduled_time, assigned_to').eq('division_id', d.id).in('status', ['booked', 'on_site']),
      sb.from('invoices').select('number, total, raised_at, job_id, ghl_invoice_number, jobs(customer_name)').eq('division_id', d.id).eq('status', 'raised'),
      sb.from('visits').select('job_id').eq('division_id', d.id),
    ])
    const worked = new Set((visits || []).map((v) => v.job_id))
    const jobOf = (id) => (jobs || []).find((j) => j.id === id)
    const add = (title, items) => { if (items.length) lines.push(`${title}\n${items.map((x) => `  - ${x}`).join('\n')}`) }
    // The To do list: what needs a person today, with the money riding on it.
    // The To do list people keep by hand: what is due today or late.
    const { data: tasks } = await sb.from('tasks').select('id, title, customer_name, assigned_to, due').eq('division_id', d.id).is('done_at', null).lte('due', today).order('due')
    const tline = (t) => `${t.due < today ? 'LATE ' : ''}${t.customer_name ? t.customer_name + ': ' : ''}${t.title}${t.assigned_to ? ` - ${who(t.assigned_to)}` : ''}`
    if (tasks?.length) lines.push(`TO DO (${APP_URL}/office/todo)\n${tasks.map((t) => `  - ${tline(t)}`).join('\n')}`)
    perOwner[d.id] = (tasks || []).map((t) => ({ owner_id: t.assigned_to, title: t.title, customer: t.customer_name, severity: t.due < today ? 'overdue' : 'today', detail: '' }))
    // Only the few things that need a decision from the office; nothing else is generated.
    let needs = []
    try { needs = (await computeTodo(sb, { divisionIds: [d.id] })).filter((i) => ['quote_approve', 'inv_unsent', 'msg_failed', 'works_missing'].includes(i.kind)) } catch (e) { console.error('todo', e.message) }
    add('Needs a decision', needs.map((i) => `${i.title} - ${i.customer || ''}${i.postcode ? `, ${i.postcode}` : ''}`))
    add('Messages that failed to send', (failed || []).map((m) => `${m.template} by ${m.channel} to ${m.to_addr || '?'}: ${m.provider_id || 'unknown error'}`))
    add('Things the app could not do (see the job\'s activity)', (shouts || []).map((a) => `${jobOf(a.job_id)?.customer_name || a.job_id}: ${a.what}`))
    add('Jobs in the next 2 days with no engineer', (jobs || []).filter((j) => !j.assigned_to && j.scheduled_date && j.scheduled_date >= today && j.scheduled_date <= inDays(2)).map((j) => `${j.job_number} ${j.customer_name}, ${j.postcode} - ${j.scheduled_date} ${j.scheduled_time || ''}`))
    add('Past jobs with no job sheet', (jobs || []).filter((j) => j.scheduled_date && j.scheduled_date < today && !worked.has(j.id)).map((j) => `${j.job_number} ${j.customer_name} - ${j.scheduled_date}, ${who(j.assigned_to)} (${j.status.replace('_', ' ')})`))
    add('On site yesterday or earlier, sheet not submitted', (jobs || []).filter((j) => j.status === 'on_site' && j.scheduled_date && j.scheduled_date < today).map((j) => `${j.job_number} ${j.customer_name} - ${who(j.assigned_to)}`))
    if (d.slug === 'property_care') {
      // the works: what the office has to do so the crew is never stood waiting
      const [{ data: works }, { data: mats }, { data: recent }] = await Promise.all([
        sb.from('jobs').select('id, job_number, customer_name, postcode, status, scheduled_date, works_days, owner_id, assigned_to, next_action, percent_complete, updated_at').eq('division_id', d.id).in('status', ['accepted', 'materials', 'works_booked', 'in_progress', 'snagging']),
        sb.from('materials').select('job_id, description, status, needed_by').eq('division_id', d.id).in('status', ['to_order', 'ordered']),
        sb.from('visits').select('job_id, date').eq('division_id', d.id).gte('date', inDays(-1)),
      ])
      const logged = new Set((recent || []).map((v) => v.job_id))
      const label = (j) => `${j.job_number} ${j.customer_name}, ${j.postcode}${j.owner_id ? ` (${who(j.owner_id)})` : ' (no owner)'}`
      add('Accepted works with no start date', (works || []).filter((j) => !j.scheduled_date).map(label))
      add('Starting in the next 7 days with materials not on site', (works || []).filter((j) => j.scheduled_date && j.scheduled_date <= inDays(7) && (mats || []).some((m) => m.job_id === j.id)).map((j) => `${label(j)} - starts ${j.scheduled_date}: ${(mats || []).filter((m) => m.job_id === j.id).map((m) => `${m.description} (${m.status.replace('_', ' ')})`).join(', ')}`))
      add('Starting in the next 7 days with no crew', (works || []).filter((j) => j.scheduled_date && j.scheduled_date >= today && j.scheduled_date <= inDays(7) && !j.assigned_to).map(label))
      add('In progress but no day logged yesterday', (works || []).filter((j) => ['in_progress', 'snagging'].includes(j.status) && !logged.has(j.id)).map((j) => `${label(j)} - ${j.percent_complete || 0}% done`))
      add('Not touched for 5 days', (works || []).filter((j) => ['accepted', 'materials'].includes(j.status) && j.updated_at && days(j.updated_at) >= 5).map((j) => `${label(j)}${j.next_action ? ` - next: ${j.next_action}` : ''}`))
    }
    add('Invoices unpaid for 14 days or more', (invoices || []).filter((i) => i.raised_at && days(i.raised_at) >= 14).map((i) => `${i.number}${i.ghl_invoice_number ? ` (GHL ${i.ghl_invoice_number})` : ''} £${Number(i.total).toFixed(2)} - ${days(i.raised_at)} days - ${i.jobs?.customer_name || jobOf(i.job_id)?.customer_name || ''}`))
    if (lines.length) out.push({ division: d, text: `${d.name} - ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}\n\n${lines.join('\n\n')}\n\nOpen the office: ${APP_URL}/office` })
  }
  if (req.query?.dry) return res.status(200).json({ ok: true, digests: out.map((o) => o.text) })
  let queued = 0
  // Each job owner (Lewis for the works, a surveyor for their quotes) gets their own items, even if they are not an admin.
  const { data: profs } = await sb.from('profiles').select('id, email, full_name').neq('active', false)
  const adminEmails = new Set([...(owners || []).map((o) => o.email), ...(admins || []).map((m) => m.profiles?.email)].filter(Boolean))
  for (const d of divisions || []) {
    const mine = {}
    for (const i of perOwner[d.id] || []) if (i.owner_id) (mine[i.owner_id] = mine[i.owner_id] || []).push(i)
    for (const [pid, its] of Object.entries(mine)) {
      const p = profs?.find((x) => x.id === pid)
      if (!p?.email || adminEmails.has(p.email)) continue
      const text = `${p.full_name.split(' ')[0]}, these are yours today (${d.name}):\n\n${its.map((i) => `  - ${i.severity === 'overdue' ? 'OVERDUE ' : ''}${i.title} - ${i.customer || ''}${i.postcode ? `, ${i.postcode}` : ''}${i.detail ? ` - ${i.detail}` : ''}`).join('\n')}\n\n${APP_URL}/office/todo`
      if (!req.query?.dry) { await sb.from('messages').insert({ division_id: d.id, channel: 'email', template: 'digest', by_label: 'System', status: 'queued', to_addr: p.email, subject: `[HUBB app] Your to do list - ${d.name}`, body: text }); queued++ }
    }
  }
  for (const o of out) for (const owner of [...(owners || []), ...(admins || []).filter((m) => m.division_id === o.division.id && m.profiles?.email && m.profiles.active !== false).map((m) => ({ email: m.profiles.email }))].filter((x, i, a) => x.email && a.findIndex((y) => y.email === x.email) === i)) {
    if (!owner.email) continue
    await sb.from('messages').insert({ division_id: o.division.id, channel: 'email', template: 'digest', by_label: 'System', status: 'queued', to_addr: owner.email, subject: `[HUBB app] ${o.division.name} - needs a look`, body: o.text })
    queued++
  }
  return res.status(200).json({ ok: true, queued, divisions: out.length, reminders })
}
