import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore, setPayStatus, addPayDay, removePayDay } from '../../data/store'
import { payRows, jobsIn, heldPayItems, payRunCsv, fieldStaffIn, personById } from '../../data/queries'
import { Modal } from '../../components/ui'
import { Field, Select, TextInput } from '../../components/form'
import { useDivision } from '../../context/DivisionContext'
import { todayISO, monthStart, monthEnd, addMonths, fmtMonth, fmtDay, fmtLong, payCutoff, payRunDate } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Button, Pill, Stat, Empty } from '../../components/ui'
import { openPdf, payStatementPdfUrl } from '../../lib/api'

// Engineer pay, by calendar month. Paid on the 16th of the following month;
// every report for the month must be in by the 1st. An engineer is paid for a
// job only once the CUSTOMER has paid - so a row here is built from pay items
// the customer paid for in the month; everything else sits in "Held".
export default function Pay() {
  const s = useStore()
  const { division, isAll, divisionId, role, isGroupOwner } = useDivision()
  const [month, setMonth] = useState(monthStart(todayISO()))
  const [addingDay, setAddingDay] = useState(false)
  const canAddDay = !isAll && (isGroupOwner || role === 'admin')
  const [open, setOpen] = useState(null)
  const end = monthEnd(month)
  const scope = isAll ? null : divisionId
  const rows = payRows(s, scope, month, end)
  const total = rows.reduce((t, r) => t + r.total, 0)
  const held = heldPayItems(s, scope)
  const heldTotal = held.reduce((t, p) => t + p.total, 0)
  const rules = division?.settings.pay
  const cutoff = payCutoff(month)
  const runDate = payRunDate(month)
  const today = todayISO()
  const isCurrent = month === monthStart(today)

  function exportCsv() {
    const blob = new Blob([payRunCsv(rows)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `engineer-pay-${month.slice(0, 7)}.csv`; a.click()
    URL.revokeObjectURL(a.href)
  }

  // Jobs attended in the month with a day's job sheet not submitted yet (a
  // clock-on with no sheet behind it) - they'll miss the run unless they're
  // in by the cut-off.
  const unsubmitted = jobsIn(s, scope).filter((j) =>
    !['cancelled', 'lost'].includes(j.status) &&
    s.time_entries.some((t) => t.job_id === j.id && t.source === 'clock' && !t.visit_id && t.date >= month && t.date <= end && t.date < today))

  return (
    <>
      <PageHeader title="Engineer pay" subtitle={isAll ? 'Every division' : division.name}
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
            <Button variant="subtle" size="sm" onClick={() => setMonth(addMonths(month, -1))}>←</Button>
            <span className="px-2 text-sm font-semibold text-white">{fmtMonth(month)}</span>
            <Button variant="subtle" size="sm" onClick={() => setMonth(addMonths(month, 1))}>→</Button>
            {!isCurrent && <Button variant="subtle" size="sm" onClick={() => setMonth(monthStart(today))}>This month</Button>}
            {canAddDay && <Button size="sm" onClick={() => setAddingDay(true)} title="Training, yard or travel day - pay that is not from a job">Add a day</Button>}
          </div>
        } />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={`Pay for ${fmtMonth(month)}`} value={formatGBP(total)} accent />
        <Stat label="Pay run" value={fmtLong(runDate)} hint={runDate < today ? 'Run date has passed' : `Reports in by ${fmtLong(cutoff)}`} />
        <Stat label="Held - customer not paid" value={formatGBP(heldTotal)} hint={held.length ? `${held.length} ${held.length === 1 ? 'job' : 'jobs'} - releases when they pay` : 'Nothing waiting'} />
        <Stat label="Not yet submitted" value={unsubmitted.length} hint={unsubmitted.length ? `Won't be paid on ${fmtLong(runDate)} unless in by ${fmtLong(cutoff)}` : 'Everything is in'} />
      </div>

      {unsubmitted.length > 0 && (
        <Card className="mb-6 border-amber-500/25 bg-amber-500/5">
          <div className="border-b border-amber-500/15 px-5 py-3"><h2 className="text-sm font-bold text-amber-200">Attended, job sheet not submitted</h2></div>
          {unsubmitted.map((j) => (
            <Link key={j.id} to={`/office/job/${j.id}`} className="flex items-center gap-3 border-b border-amber-500/10 px-5 py-3 text-sm last:border-0 hover:bg-white/5">
              <span className="min-w-0 flex-1 truncate text-white/85">{j.customer_name} <span className="text-white/35">· {j.job_number}</span></span>
              <span className="text-xs text-white/50">{s.people.find((p) => p.id === j.assigned_to)?.full_name ?? 'Unassigned'}</span>
              <span className="text-xs text-white/50">{fmtDay(j.scheduled_date)}</span>
            </Link>
          ))}
        </Card>
      )}

      {held.length > 0 && (
        <Card className="mb-6">
          <div className="border-b border-white/10 px-5 py-3">
            <h2 className="text-sm font-bold text-white">Held until the customer pays <span className="ml-1 font-normal text-white/40">{formatGBP(heldTotal)}</span></h2>
            <p className="text-[11px] text-white/40">Submitted and invoiced. The moment the customer pays, the report goes to them and this moves into the run.</p>
          </div>
          {held.map((p) => (
            <Link key={p.id} to={`/office/job/${p.job_id}`} className="flex items-center gap-3 border-b border-white/5 px-5 py-3 text-sm last:border-0 hover:bg-white/5">
              <span className="min-w-0 flex-1 truncate text-white/85">{p.job?.customer_name} <span className="text-white/35">· {p.job?.job_number}</span></span>
              <span className="w-28 truncate text-xs text-white/50">{p.person?.full_name}</span>
              <span className="w-28 text-xs text-white/50">{p.invoice?.number || 'not invoiced yet'} · {fmtDay(p.date)}</span>
              <span className="w-20 text-right font-semibold tabular text-white">{formatGBP(p.total)}</span>
            </Link>
          ))}
        </Card>
      )}

      <Card>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <h2 className="text-sm font-bold text-white">In the {fmtLong(runDate)} run <span className="ml-1 font-normal text-white/40">customers paid in {fmtMonth(month)}</span></h2>
          {rows.length > 0 && <Button size="sm" variant="ghost" onClick={exportCsv}>Export CSV</Button>}
        </div>
        <div className="hidden items-center gap-4 border-b border-white/10 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-white/35 md:flex">
          <span className="flex-1">Person</span><span className="w-14 text-right">Hours</span><span className="w-20 text-right">Labour</span><span className="w-16 text-right">Gas</span><span className="w-20 text-right">Materials</span><span className="w-24 text-right">Total</span><span className="w-20" /><span className="w-28" />
        </div>
        {rows.length ? rows.map((r) => {
          const k = `${r.division_id}:${r.profile_id}`
          const isOpen = open === k
          return (
            <div key={k} className="border-b border-white/5 last:border-0">
              <div className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <button onClick={() => setOpen(isOpen ? null : k)} className="min-w-0 flex-1 text-left">
                  <p className="text-sm font-bold text-white">{r.person?.full_name} <Link to={`/office/person/${r.profile_id}`} className="ml-1 text-[11px] font-normal text-white/40 hover:text-white">profile</Link></p>
                  <p className="text-xs text-white/40">{isAll ? `${r.division?.name} · ` : ''}{r.items.length} {r.items.length === 1 ? 'day' : 'days'} on site · {isOpen ? 'hide' : 'show'}</p>
                </button>
                <span className="flex gap-2 text-xs text-white/40"><Link to={`/doc/pay/${r.division_id}/${r.profile_id}/${month}`} className="hover:text-white">Statement</Link><button onClick={() => openPdf(payStatementPdfUrl(r.division_id, r.profile_id, month), `/doc/pay/${r.division_id}/${r.profile_id}/${month}`)} className="hover:text-white">PDF</button></span>
                <span className="w-14 text-right text-sm tabular text-white/70">{r.hours}</span>
                <span className="w-20 text-right text-sm tabular text-white/70">{formatGBP(r.labour)}</span>
                <span className="w-16 text-right text-sm tabular text-white/70">{r.gas ? formatGBP(r.gas) : '-'}</span>
                <span className="w-20 text-right text-sm tabular text-white/70">{r.materials ? formatGBP(r.materials) : '-'}</span>
                <span className="w-24 text-right text-sm font-bold tabular text-white">{formatGBP(r.total)}</span>
                <span className="w-20 text-right"><Pill tone={r.status === 'paid' ? 'green' : r.status === 'approved' ? 'accent' : 'grey'}>{r.status === 'paid' ? `paid` : r.status}</Pill></span>
                <span className="w-28 text-right">
                  {r.status === 'due' && <Button size="sm" onClick={() => setPayStatus(r.division_id, r.profile_id, month, end, 'approved')}>Approve</Button>}
                  {r.status === 'approved' && <Button size="sm" variant="ghost" onClick={() => setPayStatus(r.division_id, r.profile_id, month, end, 'paid')}>Mark paid</Button>}
                </span>
              </div>
              {isOpen && (
                <ul className="space-y-1 bg-white/[0.02] px-5 py-3">
                  {r.items.sort((a, b) => a.date.localeCompare(b.date)).map((p) => {
                    const j = s.jobs.find((x) => x.id === p.job_id)
                    return (
                      <li key={p.id} className="flex items-center gap-3 text-xs">
                        <span className="w-24 text-white/50">{p.job_id ? 'paid ' : ''}{fmtDay(p.job_id ? p.earned : p.date)}</span>
                        {p.job_id ? <Link to={`/office/job/${p.job_id}`} className="min-w-0 flex-1 truncate text-white/80 hover:underline">{j?.customer_name} <span className="text-white/35">· {j?.job_number}{p.visit_id && s.visits?.filter((v) => v.job_id === p.job_id).length > 1 ? ` · day ${s.visits.find((v) => v.id === p.visit_id)?.day_no}` : ''}</span></Link> : <span className="min-w-0 flex-1 truncate text-white/80">{p.note || 'Day'} <span className="text-white/35">· not a job</span>{p.status === 'due' && canAddDay && <button onClick={() => { if (window.confirm(`Remove ${p.note || 'this day'} (${formatGBP(p.total)})?`)) removePayDay(p.id).catch((e) => window.alert(e.message)) }} className="ml-2 text-[11px] text-red-300 hover:underline">remove</button>}</span>}
                        <span className="w-14 text-right tabular text-white/50">{p.hours} hr</span>
                        <span className="w-20 text-right tabular text-white/50">{formatGBP(p.labour)}</span>
                        <span className="w-16 text-right tabular text-white/50">{p.gas ? formatGBP(p.gas) : '-'}</span>
                        <span className="w-20 text-right tabular text-white/50">{p.materials ? formatGBP(p.materials) : '-'}{p.capped && <span className="text-amber-300"> cap</span>}</span>
                        <span className="w-24 text-right font-semibold tabular text-white">{formatGBP(p.total)}</span>
                        <span className="w-20" /><span className="w-28" />
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )
        }) : <Empty>No customer payments in {fmtMonth(month)} yet.</Empty>}
      </Card>

      <p className="mt-4 text-xs leading-relaxed text-white/40">
        Paid on the 16th for the previous month; reports in by the 1st. An engineer is paid for a job only once the
        customer has paid - the job then counts in the month the customer paid. {rules && <>Pay is the engineer's share of each invoice: {rules.labour_share_pct ?? '-'}% of on-site hours,
        {' '}{rules.gas_share_pct ?? '-'}% of tracer gas, {rules.materials_reimburse_pct}% of materials at cost
        {rules.materials_cap != null ? ` (capped at ${formatGBP(rules.materials_cap)})` : ' (cap to confirm)'} - set on the <Link to="/office/rates" className="accent">Rates</Link> page.</>}
      </p>
      {addingDay && <AddDayModal division={division} onClose={() => setAddingDay(false)} />}
    </>
  )
}

// A day that was not a job: training, yard, travel. Paid at the person's day
// rate by default, due straight away (no customer to wait for), in the month
// it happened.
export function AddDayModal({ division, onClose, profileId = '', date }) {
  const s = useStore()
  const staff = fieldStaffIn(s, division.id)
  const KINDS = [['Training day', 'Training'], ['Yard day', 'Yard'], ['Travel day', 'Travel'], ['Other', 'Other']]
  const [f, setF] = useState({ profile_id: profileId, date: date || todayISO(), kind: 'Training day', note: '', amount: profileId ? String(personById(s, profileId)?.day_rate || '') : '', hours: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const pick = (e) => { const p = personById(s, e.target.value); setF((x) => ({ ...x, profile_id: e.target.value, amount: x.amount || (p?.day_rate ? String(p.day_rate) : '') })) }
  const ok = f.profile_id && f.date && Number(f.amount) > 0
  const save = async () => {
    setBusy(true); setErr('')
    try { await addPayDay({ division_id: division.id, profile_id: f.profile_id, date: f.date, note: f.kind === 'Other' ? (f.note || 'Other') : `${f.kind}${f.note ? ` - ${f.note}` : ''}`, amount: Number(f.amount), hours: Number(f.hours) || 0 }); onClose() }
    catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const person = personById(s, f.profile_id)
  return (
    <Modal open title="Add a day" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : 'Add'}</Button></>}>
      <p className="mb-4 text-xs text-white/45">Pay for a day that was not a job. It goes into the month it happened and is due straight away.</p>
      <Field label="Who"><Select value={f.profile_id} onChange={pick} placeholder="Choose someone" options={staff.map((m) => ({ value: m.profile_id, label: `${m.person.full_name}${m.person.pay_type === 'day_rate' && m.person.day_rate ? ` (day rate £${m.person.day_rate})` : ''}` }))} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><TextInput type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="What"><Select value={f.kind} onChange={set('kind')} options={KINDS.map(([v, l]) => ({ value: v, label: l }))} /></Field>
      </div>
      <Field label="Note" hint="Optional - shows on their statement"><TextInput value={f.note} onChange={set('note')} placeholder={f.kind === 'Other' ? 'What was it for' : 'e.g. tracer gas course, Colchester'} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (£)" hint={person?.pay_type === 'day_rate' && person.day_rate ? `Their day rate is £${person.day_rate}` : person ? 'No day rate on their account - type the amount' : ''}><TextInput type="number" min="0" step="5" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Hours" hint="Optional"><TextInput type="number" min="0" step="0.5" value={f.hours} onChange={set('hours')} /></Field>
      </div>
      {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
    </Modal>
  )
}
