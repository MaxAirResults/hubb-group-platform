import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useStore, updatePerson, setMembership, isLive } from '../../data/store'
import { useAuth } from '../../context/AuthContext'
import { Field, TextInput, Select } from '../../components/form'
import { personById, jobsIn, divisionById, payRows, heldPayItems, invoicesFor, invoiceTotals } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { isFieldActive, isOpen } from '../../lib/status'
import { todayISO, monthStart, monthEnd, fmtMonth, fmtDay, fmtWhen, fmtLong, payRunDate } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Stat, Pill, Empty, Button, Modal } from '../../components/ui'
import StatusBadge from '../../components/StatusBadge'
import JobRow from '../../components/JobRow'

// One person, everything about what they're doing. Engineers: jobs, hours,
// pay, reports, activity. Office: roles and activity. Messaging and to-dos
// will hang off this page later.
export default function Person() {
  const { id } = useParams()
  const s = useStore()
  const { isAll, divisionId } = useDivision()
  const { profile: me } = useAuth()
  const [editing, setEditing] = useState(false)
  const person = personById(s, id)
  if (!person) return <Card><Empty>No such person. <Link to="/office/team" className="accent">Team</Link></Empty></Card>

  const memberships = s.members.filter((m) => m.profile_id === id).map((m) => ({ ...m, division: divisionById(s, m.division_id) }))
  // Group owner edits anyone; a division admin edits people in their division (not the owner).
  const canEdit = me?.is_group_owner || (!person.is_group_owner && memberships.some((m) => s.members.some((x) => x.profile_id === me?.id && x.division_id === m.division_id && x.role === 'admin')))
  const isField = memberships.some((m) => ['engineer', 'surveyor'].includes(m.role))
  const scope = isAll ? null : divisionId
  const jobs = jobsIn(s, scope).filter((j) => j.assigned_to === id)
  const today = todayISO(), month = monthStart(today), mEnd = monthEnd(month)
  const slug = (j) => divisionById(s, j.division_id)?.slug
  const live = jobs.filter((j) => isFieldActive(slug(j), j.status)).sort((a, b) => `${a.scheduled_date}${a.scheduled_time}`.localeCompare(`${b.scheduled_date}${b.scheduled_time}`))
  const onToday = live.filter((j) => j.scheduled_date === today)
  const upcoming = live.filter((j) => j.scheduled_date > today)
  const recent = jobs.filter((j) => !isFieldActive(slug(j), j.status)).sort((a, b) => (b.scheduled_date || '').localeCompare(a.scheduled_date || '')).slice(0, 12)
  // days on site this month (lead or second engineer), what those days billed
  const daysThisMonth = (s.visits || []).filter((v) => (v.profile_id === id || v.helper_id === id) && v.date >= month && v.date <= mEnd)
  const jobsThisMonth = new Set(daysThisMonth.map((v) => v.job_id)).size
  const hoursThisMonth = s.time_entries.filter((t) => t.profile_id === id && t.hours && t.date >= month && t.date <= mEnd).reduce((t, e) => t + e.hours, 0)
  const billedThisMonth = daysThisMonth.reduce((t, v) => { const inv = v.invoice_id && s.invoices.find((i) => i.id === v.invoice_id); return t + (inv && inv.status !== 'draft' ? invoiceTotals(inv, divisionById(s, inv.division_id)?.vat_rate).subtotal : 0) }, 0)
  const payThisMonth = payRows(s, scope, month, mEnd).filter((r) => r.profile_id === id)
  const payDue = payThisMonth.reduce((t, r) => t + r.total, 0)
  const held = heldPayItems(s, scope).filter((p) => p.profile_id === id)
  const activity = s.activity.filter((a) => a.who === person.full_name).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15)

  return (
    <>
      <PageHeader
        title={person.full_name}
        subtitle={<span className="flex flex-wrap items-center gap-2">{person.email}{person.phone ? ` · ${person.phone}` : ''}
          {person.active === false && <Pill tone="red">Switched off</Pill>}
          {person.is_group_owner ? <Pill tone="green">Group owner</Pill> : memberships.map((m) => (
            <span key={m.division_id} className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ backgroundColor: `${m.division?.accent}24`, color: m.division?.accent }}>{m.division?.name} · {m.role}</span>
          ))}</span>}
        actions={<span className="flex items-center gap-3">{canEdit && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit account</Button>}<Link to="/office/team" className="text-sm text-white/50 hover:text-white">← Team</Link></span>}
      />
      {editing && <EditModal person={person} memberships={memberships} divisions={s.divisions.filter((d) => d.active)} isOwner={Boolean(me?.is_group_owner)} onClose={() => setEditing(false)} />}

      {isField ? (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label={`Days on site · ${fmtMonth(month).split(' ')[0]}`} value={daysThisMonth.length} accent hint={`${jobsThisMonth} job${jobsThisMonth === 1 ? '' : 's'} · ${hoursThisMonth} hr`} />
            <Stat label="Billed this month" value={formatGBP(billedThisMonth)} hint="from their days on site, ex VAT" />
            <Stat label="Pay this month" value={formatGBP(payDue)} hint={`paid ${fmtLong(payRunDate(month))}`} />
            <Stat label="Held - customer not paid" value={formatGBP(held.reduce((t, p) => t + p.total, 0))} hint={held.length ? `${held.length} job${held.length === 1 ? '' : 's'}` : 'Nothing waiting'} />
          </div>

          <div className="grid gap-6 xl:grid-cols-5">
            <div className="space-y-6 xl:col-span-3">
              <Card>
                <Head title="Today" count={onToday.length} />
                {onToday.length ? onToday.map((j) => <JobRow key={j.id} job={j} showDivision={isAll} />) : <Empty>Nothing on today.</Empty>}
              </Card>
              <Card>
                <Head title="Coming up" count={upcoming.length} />
                {upcoming.length ? upcoming.map((j) => <JobRow key={j.id} job={j} showDivision={isAll} />) : <Empty>Nothing booked ahead.</Empty>}
              </Card>
              <Card>
                <Head title="Recent jobs" />
                {recent.length ? recent.map((j) => {
                  const r = s.reports.find((x) => x.job_id === j.id)
                  return (
                    <Link key={j.id} to={`/office/job/${j.id}`} className="flex items-center gap-3 border-b border-white/5 px-4 py-3 last:border-0 hover:bg-white/[0.04]">
                      <span className="w-24 text-xs text-white/40">{fmtDay(j.scheduled_date)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-white/85">{j.customer_name} <span className="text-white/35">· {j.postcode}</span></span>
                      <span className="text-xs text-white/40">{r?.hours ? `${r.hours} hr` : ''}</span>
                      <StatusBadge slug={slug(j)} status={j.status} />
                    </Link>
                  )
                }) : <Empty>No completed jobs yet.</Empty>}
              </Card>
            </div>

            <div className="space-y-6 xl:col-span-2">
              <Card>
                <Head title="Pay" link={payThisMonth[0] ? `/doc/pay/${payThisMonth[0].division_id}/${id}/${month}` : null} linkLabel="Statement" />
                <div className="px-4 py-3 text-sm">
                  {payThisMonth.length ? payThisMonth.map((r) => (
                    <div key={r.division_id} className="mb-2">
                      <div className="flex items-baseline justify-between"><span className="text-white/70">{fmtMonth(month)}{isAll ? ` · ${r.division?.name}` : ''}</span><span className="font-bold tabular text-white">{formatGBP(r.total)}</span></div>
                      <p className="text-[11px] text-white/40">{r.items.length} job{r.items.length === 1 ? '' : 's'} · {r.hours} hr · <Pill tone={r.status === 'paid' ? 'green' : r.status === 'approved' ? 'accent' : 'grey'}>{r.status}</Pill></p>
                    </div>
                  )) : <p className="text-white/40">Nothing in this month's run yet.</p>}
                  {held.length > 0 && (
                    <ul className="mt-3 space-y-1 border-t border-white/10 pt-3">
                      {held.map((p) => <li key={p.id} className="flex justify-between text-xs"><span className="truncate text-white/55">{p.job?.customer_name} <span className="text-white/30">· held</span></span><span className="tabular text-white/70">{formatGBP(p.total)}</span></li>)}
                    </ul>
                  )}
                </div>
              </Card>
              <Card>
                <Head title="Activity" />
                {activity.length ? (
                  <ol className="px-4 py-3">
                    {activity.map((a) => { const j = s.jobs.find((x) => x.id === a.job_id); return (
                      <li key={a.id} className="border-b border-white/5 py-2 last:border-0">
                        <p className="text-sm text-white/80">{a.what}</p>
                        <p className="text-[11px] text-white/35">{fmtWhen(a.at)}{j ? <> · <Link to={`/office/job/${j.id}`} className="accent">{j.customer_name}</Link></> : ''}</p>
                      </li>) })}
                  </ol>
                ) : <Empty>Nothing yet.</Empty>}
              </Card>
              <Card className="border-dashed p-4">
                <p className="text-sm font-bold text-white/70">Coming here</p>
                <p className="mt-1 text-xs text-white/40">Messages with {person.full_name.split(' ')[0]}, their to-do list, documents (certificates, van checks), and availability.</p>
              </Card>
            </div>
          </div>
        </>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <Head title="Activity" />
            {activity.length ? (
              <ol className="px-4 py-3">
                {activity.map((a) => { const j = s.jobs.find((x) => x.id === a.job_id); return (
                  <li key={a.id} className="border-b border-white/5 py-2 last:border-0">
                    <p className="text-sm text-white/80">{a.what}</p>
                    <p className="text-[11px] text-white/35">{fmtWhen(a.at)}{j ? <> · <Link to={`/office/job/${j.id}`} className="accent">{j.customer_name}</Link></> : ''}</p>
                  </li>) })}
              </ol>
            ) : <Empty>Nothing yet.</Empty>}
          </Card>
          <Card className="border-dashed p-4 self-start">
            <p className="text-sm font-bold text-white/70">Coming here</p>
            <p className="mt-1 text-xs text-white/40">Messages, to-do list, what they're working on.</p>
          </Card>
        </div>
      )}
    </>
  )
}

function Head({ title, count, link, linkLabel }) {
  return (
    <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
      <h2 className="text-sm font-bold text-white">{title} {count > 0 && <span className="ml-1 text-white/40">{count}</span>}</h2>
      {link && <Link to={link} className="accent text-xs font-semibold">{linkLabel} →</Link>}
    </div>
  )
}

const ROLES = [
  { value: 'admin', label: 'Admin - runs the division' },
  { value: 'manager', label: 'Manager - office' },
  { value: 'engineer', label: 'Engineer - field' },
  { value: 'surveyor', label: 'Surveyor - field' },
]

// Name, login email, mobile, a new password, their role in each division,
// and the on/off switch. Login changes go through the server (auth).
function EditModal({ person, memberships, divisions, isOwner, onClose }) {
  const [f, setF] = useState({ full_name: person.full_name || '', email: person.email || '', phone: person.phone || '', password: '', pay_type: person.pay_type || 'share', day_rate: person.day_rate ?? '' })
  const [roles, setRoles] = useState(Object.fromEntries(memberships.map((m) => [m.division_id, m.role])))
  const [active, setActive] = useState(person.active !== false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const ok = f.full_name.trim() && /.+@.+\..+/.test(f.email.trim()) && (!f.password || f.password.length >= 8)
  async function save() {
    setBusy(true); setErr('')
    try {
      await updatePerson({ profile_id: person.id, full_name: f.full_name.trim(), email: f.email.trim(), phone: f.phone.trim(), password: f.password || undefined, active, pay_type: f.pay_type, day_rate: f.pay_type === 'day_rate' ? Number(f.day_rate) || 0 : null })
      for (const d of divisions) {
        const was = memberships.find((m) => m.division_id === d.id)?.role || null, now = roles[d.id] || null
        if (was !== now) await setMembership(d.id, person.id, now)
      }
      onClose()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal open title={`Edit ${person.full_name.split(' ')[0]}'s account`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></>}>
      <Field label="Full name"><TextInput value={f.full_name} onChange={set('full_name')} autoFocus /></Field>
      <Field label="Email" hint="This is their login. Changing it changes what they sign in with."><TextInput value={f.email} onChange={set('email')} inputMode="email" autoComplete="off" /></Field>
      <Field label="Mobile"><TextInput value={f.phone} onChange={set('phone')} inputMode="tel" /></Field>
      {Object.values(roles).some((r) => ['engineer', 'surveyor'].includes(r)) && <>
      <Field label="How they are paid" hint="Engineers get their share of each day (labour share, gas share, materials). A labourer gets a flat day rate and the rest of the day's labour stays with HUBB. Office staff are salaried, so this only appears for field roles.">
        <Select value={f.pay_type} onChange={set('pay_type')} options={[{ value: 'share', label: 'Share of the day (engineer)' }, { value: 'day_rate', label: 'Day rate (labourer)' }]} />
      </Field>
      {f.pay_type === 'day_rate' && <Field label="Day rate (£)"><TextInput type="number" min="0" step="5" value={f.day_rate} onChange={set('day_rate')} /></Field>}
      </>}
      {isLive && (
        <Field label="New password" hint="Leave blank to keep theirs. At least 8 characters - tell them, they can change it with “Forgot your password?”.">
          <TextInput value={f.password} onChange={set('password')} autoComplete="new-password" />
        </Field>
      )}
      {!person.is_group_owner && divisions.map((d) => (
        <Field key={d.id} label={`Role in ${d.name}`}>
          <Select value={roles[d.id] || ''} onChange={(e) => setRoles((r) => ({ ...r, [d.id]: e.target.value || null }))} placeholder="Not in this division"
            options={ROLES} />
        </Field>
      ))}
      {isOwner && !person.is_group_owner && (
        <label className="mt-2 flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/80">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-5 w-5" />
          <span>Can sign in <span className="block text-[11px] text-white/40">Untick when someone leaves. Their jobs and pay history stay.</span></span>
        </label>
      )}
      {err && <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-200">{err}</p>}
    </Modal>
  )
}
