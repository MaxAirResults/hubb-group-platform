import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore, publishTimesheets, sendTimesheet, editTimeEntry, editPayDay, removePayDay, deleteTimeEntry } from '../../data/store'
import { timesheetRows, timesheetFor, timesheetPeople } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { todayISO, monthStart, addMonths, fmtMonth, fmtDay, fmtWhen } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Button, Pill, Stat, Empty, Modal } from '../../components/ui'
import { Field, TextInput, TimeInput } from '../../components/form'
import { openPdf, timesheetPdfUrl } from '../../lib/api'
import EditVisitModal from '../../components/EditVisitModal'
import { AddDayModal } from './Pay'

const TONE = { published: 'grey', sent: 'accent', confirmed: 'green', queried: 'red' }
const LABEL = { published: 'To check', sent: 'Sent to engineer', confirmed: 'Confirmed', queried: 'Queried' }
const h = (n) => (Number(n) ? String(Math.round(Number(n) * 100) / 100) : '-')

// Monthly timesheets: one per person, published on the 1st for the month just
// gone (or here, any time). The office checks the hours, fixes what is wrong,
// sends each one to the engineer, and the engineer confirms it in their app.
export default function Timesheets() {
  const s = useStore()
  const { division, isAll, divisionId, role, isGroupOwner } = useDivision()
  const [month, setMonth] = useState(addMonths(monthStart(todayISO()), -1))
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState('')
  const [edit, setEdit] = useState(null)      // { row, profileId }
  const [addDay, setAddDay] = useState(null)  // profile id
  const canEdit = isGroupOwner || role === 'admin'
  const today = todayISO()
  if (isAll) return <><PageHeader title="Timesheets" subtitle="Every division" /><Empty>Timesheets are per team - pick one at the top.</Empty></>

  const people = timesheetPeople(s, divisionId, month)
  const items = people.map((p) => ({ person: p, sheet: timesheetFor(s, divisionId, p.id, month), ...timesheetRows(s, divisionId, p.id, month) })).filter((x) => x.rows.length || x.sheet)
  const count = (st) => items.filter((x) => x.sheet?.status === st).length
  const unpublished = items.filter((x) => !x.sheet && x.rows.length)
  const unsent = items.filter((x) => x.sheet && x.sheet.status === 'published')
  const run = async (key, fn) => { setBusy(key); try { await fn() } catch (e) { window.alert(e.message) } finally { setBusy('') } }
  const sendAll = () => run('send-all', async () => { for (const x of unsent) await sendTimesheet(x.sheet.id) })
  const monthDone = month < monthStart(today)

  return (
    <>
      <PageHeader title="Timesheets" subtitle={division.name}
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
            <Button variant="subtle" size="sm" onClick={() => setMonth(addMonths(month, -1))}>←</Button>
            <span className="px-2 text-sm font-semibold text-white">{fmtMonth(month)}</span>
            <Button variant="subtle" size="sm" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= monthStart(today)}>→</Button>
            {canEdit && unpublished.length > 0 && <Button size="sm" variant="subtle" disabled={!!busy} onClick={() => run('publish', () => publishTimesheets(divisionId, month))}>{busy === 'publish' ? 'Publishing…' : `Publish ${unpublished.length}`}</Button>}
            {canEdit && unsent.length > 0 && <Button size="sm" disabled={!!busy} onClick={() => { if (window.confirm(`Email ${unsent.length} timesheet${unsent.length === 1 ? '' : 's'} to the engineers to check?`)) sendAll() }}>{busy === 'send-all' ? 'Sending…' : `Send ${unsent.length} to engineers`}</Button>}
          </div>
        } />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="People with time" value={items.length} hint={unpublished.length ? `${unpublished.length} not published yet` : monthDone ? 'All published' : 'Month still running'} />
        <Stat label="Sent, waiting on the engineer" value={count('sent')} />
        <Stat label="Confirmed" value={count('confirmed')} accent />
        <Stat label="Queried" value={count('queried')} hint={count('queried') ? 'Read their note below and fix the hours' : ''} />
      </div>

      {!monthDone && <p className="mb-4 text-xs text-amber-200/80">{fmtMonth(month)} is still running. Timesheets are published automatically on the 1st of next month; you can publish early if you want.</p>}

      <Card>
        <div className="hidden items-center gap-4 border-b border-white/10 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-white/35 md:flex">
          <span className="flex-1">Person</span><span className="w-14 text-right">Days</span><span className="w-16 text-right">Rate 1</span><span className="w-16 text-right">Rate 2</span><span className="w-16 text-right">Hours</span><span className="w-32 text-right">Status</span><span className="w-44" />
        </div>
        {items.length ? items.map((x) => {
          const isOpen = open === x.person.id, st = x.sheet?.status
          return (
            <div key={x.person.id} className="border-b border-white/5 last:border-0">
              <div className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <button onClick={() => setOpen(isOpen ? null : x.person.id)} className="min-w-0 flex-1 text-left">
                  <p className="text-sm font-bold text-white">{x.person.full_name} <Link to={`/office/person/${x.person.id}`} className="ml-1 text-[11px] font-normal text-white/40 hover:text-white">profile</Link></p>
                  <p className="text-xs text-white/40">{x.sheet?.sent_at ? `sent ${fmtWhen(x.sheet.sent_at).toLowerCase()}` : x.sheet ? `published ${fmtWhen(x.sheet.published_at).toLowerCase()}` : 'not published'}{x.sheet?.answered_at ? ` · answered ${fmtWhen(x.sheet.answered_at).toLowerCase()}` : ''} · {isOpen ? 'hide' : 'show the days'}</p>
                </button>
                <span className="flex gap-2 text-xs text-white/40"><Link to={`/doc/timesheet/${divisionId}/${x.person.id}/${month}`} className="hover:text-white">View</Link><button onClick={() => openPdf(timesheetPdfUrl(divisionId, x.person.id, month), `/doc/timesheet/${divisionId}/${x.person.id}/${month}`)} className="hover:text-white">PDF</button></span>
                <span className="w-14 text-right text-sm tabular text-white/70">{x.totals.days}</span>
                <span className="w-16 text-right text-sm tabular text-white/70">{h(x.totals.r1)}</span>
                <span className="w-16 text-right text-sm tabular text-white/70">{h(x.totals.r2)}</span>
                <span className="w-16 text-right text-sm font-bold tabular text-white">{h(x.totals.hours)}</span>
                <span className="w-32 text-right">{st ? <Pill tone={TONE[st]}>{LABEL[st]}</Pill> : <Pill tone="grey">Not published</Pill>}</span>
                <span className="flex w-44 justify-end gap-2">
                  {canEdit && !x.sheet && <Button size="sm" variant="subtle" disabled={!!busy} onClick={() => run(x.person.id, () => publishTimesheets(divisionId, month, x.person.id))}>Publish</Button>}
                  {canEdit && x.sheet && st !== 'confirmed' && <Button size="sm" variant={st === 'published' ? 'primary' : 'ghost'} disabled={!!busy} onClick={() => run(x.person.id, () => sendTimesheet(x.sheet.id))}>{busy === x.person.id ? 'Sending…' : st === 'published' ? 'Send to engineer' : 'Send again'}</Button>}
                  {canEdit && st === 'confirmed' && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run(x.person.id, () => sendTimesheet(x.sheet.id))} title="If you changed something after they confirmed">Send again</Button>}
                </span>
              </div>
              {x.sheet?.engineer_note && <p className={`mx-5 mb-3 rounded-lg border px-3 py-2 text-xs ${st === 'queried' ? 'border-red-500/30 bg-red-500/10 text-red-100' : 'border-white/10 bg-white/5 text-white/60'}`}>{x.person.full_name.split(' ')[0]} said: "{x.sheet.engineer_note}"</p>}
              {isOpen && (
                <div className="bg-white/[0.02] px-5 py-3">
                  <table className="w-full text-xs">
                    <thead><tr className="text-[10px] font-semibold uppercase tracking-wider text-white/35">
                      <th className="py-1 text-left">Date</th><th className="py-1 text-left">Job</th><th className="py-1 text-center">Start</th><th className="py-1 text-center">Finish</th><th className="py-1 text-right">Rate 1</th><th className="py-1 text-right">Rate 2</th><th className="py-1 text-right">Hours</th><th className="py-1 text-left pl-3">Note</th><th />
                    </tr></thead>
                    <tbody>
                      {x.rows.map((r) => (
                        <tr key={r.id} className="border-t border-white/5">
                          <td className="py-1.5 text-white/60">{fmtDay(r.date)}</td>
                          <td className="py-1.5 text-white/85">{r.kind === 'job' ? <Link to={`/office/job/${r.job?.id}`} className="hover:underline">{r.job?.customer_name} <span className="text-white/35">· {r.job?.job_number}{r.visit?.day_no && s.visits.filter((v) => v.job_id === r.job?.id).length > 1 ? ` · day ${r.visit.day_no}` : ''}{r.role === 'second' ? ' · second engineer' : ''}</span></Link> : <>{r.note} <span className="text-white/35">· not a job · {formatGBP(r.amount)}</span></>}</td>
                          <td className="py-1.5 text-center tabular text-white/60">{r.start || '-'}</td><td className="py-1.5 text-center tabular text-white/60">{r.end || '-'}</td>
                          <td className="py-1.5 text-right tabular text-white/70">{h(r.r1)}</td><td className="py-1.5 text-right tabular text-white/70">{h(r.r2)}</td><td className="py-1.5 text-right font-semibold tabular text-white">{h(r.hours)}</td>
                          <td className="py-1.5 pl-3 text-white/45">{r.kind === 'job' ? r.note : ''}</td>
                          <td className="py-1.5 text-right">
                            {canEdit && (r.kind === 'job' && r.visit
                              ? <><button onClick={() => setEdit({ row: r, profileId: x.person.id, what: 'hours' })} className="accent text-[11px] hover:underline">Hours</button><button onClick={() => setEdit({ row: r, profileId: x.person.id, what: 'times' })} className="ml-2 text-[11px] text-white/50 hover:underline">Note</button></>
                              : <button onClick={() => setEdit({ row: r, profileId: x.person.id, what: 'times' })} className="accent text-[11px] hover:underline">Edit</button>)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!x.rows.length && <p className="py-2 text-xs text-white/40">Nothing recorded in {fmtMonth(month)}.</p>}
                  {canEdit && <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAddDay(x.person.id)}>Add a day that was not a job</Button>}
                </div>
              )}
            </div>
          )
        }) : <Empty>No time recorded in {fmtMonth(month)} and nothing published.</Empty>}
      </Card>

      <p className="mt-4 text-xs leading-relaxed text-white/40">
        Rate 1 and rate 2 hours come from the job sheets. "Hours" on a job day opens the day's crew edit (the pay follows); "Note" adds a note the engineer sees on that day and fixes the clock-on and clock-off shown.
        Timesheets for the month just gone are published on the 1st at 7am. Send them, the engineer presses "Looks right" or tells you what is wrong, and that shows here.
      </p>

      {edit?.what === 'hours' && <EditVisitModal open visit={edit.row.visit} divisionId={divisionId} onClose={() => setEdit(null)} />}
      {edit?.what === 'times' && <EntryModal row={edit.row} onClose={() => setEdit(null)} />}
      {addDay && <AddDayModal division={division} profileId={addDay} date={month < monthStart(today) ? month : today} onClose={() => setAddDay(null)} />}
    </>
  )
}

// Fix a day's clock times and note (hours too when no job sheet is behind
// it), or what a non-job day was.
function EntryModal({ row, onClose }) {
  const isDay = row.kind === 'day', freeHours = !isDay && !row.visit
  const [f, setF] = useState({ start: row.start || '', end: row.end || '', note: row.note || '', hours: String(row.hours || ''), amount: String(row.amount || '') })
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const save = async () => {
    setBusy(true); setErr('')
    try {
      if (isDay) await editPayDay({ id: row.id, note: f.note, hours: f.hours, amount: f.amount })
      else await editTimeEntry({ id: row.id, start_time: f.start, end_time: f.end, note: f.note, hours: freeHours ? f.hours : undefined })
      onClose()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!window.confirm(isDay ? `Remove ${row.note} (${formatGBP(row.amount)})?` : 'Remove this time entry? No pay is attached to it.')) return
    setBusy(true); try { if (isDay) await removePayDay(row.id); else await deleteTimeEntry(row.id); onClose() } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal open title={`${fmtDay(row.date)} · ${isDay ? 'not a job' : `${row.job?.customer_name || 'job'}`}`} onClose={onClose}
      footer={<>{(isDay ? row.status === 'due' : freeHours) && <Button variant="ghost" className="mr-auto text-red-300" disabled={busy} onClick={remove}>Remove</Button>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></>}>
      {isDay ? (
        <>
          <Field label="What it was"><TextInput value={f.note} onChange={set('note')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Hours"><TextInput type="number" min="0" step="0.5" value={f.hours} onChange={set('hours')} /></Field>
            <Field label="Amount (£)" hint={row.status !== 'due' ? 'Already approved or paid - amount is fixed' : ''}><TextInput type="number" min="0" step="5" value={f.amount} onChange={set('amount')} disabled={row.status !== 'due'} /></Field>
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-xs text-white/45">{row.visit ? 'A note for this day (the engineer sees it on their timesheet) and the clock times. The hours are set on the day itself (Hours) so the pay follows.' : 'No job sheet is behind this entry, so the hours can be changed here. No pay is attached to it.'}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start"><TimeInput value={f.start} onChange={set('start')} /></Field>
            <Field label="Finish"><TimeInput value={f.end} onChange={set('end')} /></Field>
          </div>
          {freeHours && <Field label="Hours"><TextInput type="number" min="0" step="0.5" value={f.hours} onChange={set('hours')} /></Field>}
          <Field label="Note" hint="Shows on this day of the timesheet, for the engineer too"><TextInput value={f.note} onChange={set('note')} placeholder="e.g. Half day - sent home at 12, paid for the full day" /></Field>
        </>
      )}
      {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
    </Modal>
  )
}
