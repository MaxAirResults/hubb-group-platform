import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useStore, clockOn, markPaid } from '../../data/store'
import { isWorks } from '../../lib/status'
import { orderListFor, ORDER_STATUS, worksEnd } from '../../data/queries'
import { jobById, divisionById, reportFor, openEntryFor, invoiceTotals, visitsFor, invoicesFor, invoiceOfVisit, payItemsFor, personById } from '../../data/queries'
import { formatGBP } from '../../lib/money'
import { useAuth } from '../../context/AuthContext'
import { fmtDay, nowHHMM, hoursBetween, todayISO } from '../../lib/dates'
import { Card, Button, Empty, Pill } from '../../components/ui'
import StatusBadge from '../../components/StatusBadge'
import Notes from '../../components/Notes'
import CrewSurveyCard from '../../components/CrewSurveyCard'
import PhotoPicker from '../../components/PhotoPicker'
import { openPdf, reportPdfUrl } from '../../lib/api'
import { PhoneIcon, PinIcon, FileIcon } from '../../components/icons'

export default function FieldJobDetail() {
  const { id } = useParams()
  const s = useStore()
  const { profile } = useAuth()
  const job = jobById(s, id)
  if (!job) return <Card><Empty>Job not found. <Link to="/field/jobs" className="accent">My jobs</Link></Empty></Card>

  const division = divisionById(s, job.division_id)
  const report = reportFor(s, job.id)
  const visits = visitsFor(s, job.id)
  if (isWorks(division?.slug)) return <WorksJob job={job} division={division} visits={visits} profile={profile} s={s} />
  const canArrive = job.status === 'booked' && !job.return_requested
  const onSite = job.status === 'on_site'
  const clock = openEntryFor(s, job.id, profile.id)
  const lastVisit = visits[visits.length - 1] || null
  const continuing = canArrive && lastVisit?.continues
  const dayNo = visits.length + (onSite || canArrive ? 1 : 0)
  const multiDay = visits.length > 1 || Boolean(lastVisit?.continues)
  // A sheet filed today, unless the engineer has clocked on again since (back the same day = a new day)
  const sheetToday = !onSite && lastVisit?.date === todayISO() && lastVisit?.profile_id === profile.id
  const sheetDay = sheetToday ? lastVisit.day_no : dayNo
  // Finishing needs the report filed with the remedial works answered.
  const reportDone = Boolean(report?.submitted_at) && Boolean((report?.remedial_required || '').trim())
  // The second engineer sees the job but the lead does the report and sheet.
  const helping = job.assigned_to !== profile.id
  const lead = personById(s, job.assigned_to)
  const mate = personById(s, job.helper_id)

  return (
    <>
      <Link to="/field/jobs" className="mb-3 inline-block text-sm text-white/45">← My jobs</Link>
      <h1 className="text-xl font-extrabold text-white">{job.customer_name}</h1>
      <p className="text-sm text-white/40">{job.job_number}</p>
      <div className="mb-4 mt-2 flex items-center gap-2"><StatusBadge slug={division.slug} status={job.status} />
        {job.priority !== 'standard' && <Pill tone={job.priority === 'emergency' ? 'red' : 'amber'}>{job.priority}</Pill>}
        {continuing && <Pill tone="accent">Day {dayNo}</Pill>}
      </div>

      <Card className="mb-3 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Address</p>
        <p className="mt-1 text-base text-white/85">{job.address}</p>
        <p className="accent text-base font-bold">{job.postcode}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${job.address}, ${job.postcode}`)}`} target="_blank" rel="noreferrer"
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm font-semibold text-white/80 active:bg-white/10"><PinIcon width="16" height="16" /> Navigate</a>
          <a href={`tel:${(job.customer_phone || '').replace(/\s/g, '')}`}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm font-semibold text-white/80 active:bg-white/10"><PhoneIcon width="16" height="16" /> Call</a>
        </div>
      </Card>

      <Card className="mb-4 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">What was reported</p>
        <p className="mt-1.5 text-sm leading-relaxed text-white/75">{job.reported || '-'}</p>
        {job.return_requested ? (
          <p className="mt-3 text-sm text-amber-200/90">Return requested for {job.return_date ? fmtDay(job.return_date) : 'a date'}{job.return_time ? ` at ${job.return_time}` : ''}<span className="block text-xs text-white/45">The office books it in with the customer - you'll see the date here once it's booked.</span></p>
        ) : job.scheduled_date && (
          <p className="mt-3 text-sm text-white/50">{continuing ? 'Return ' : ''}{fmtDay(job.scheduled_date)}{job.scheduled_time && <> at <span className="font-bold tabular text-white/80">{job.scheduled_time}</span></>}</p>
        )}
        {!helping && mate && <p className="mt-2 text-sm text-white/50">With <span className="font-semibold text-white/80">{mate.full_name}</span> as second engineer - put their hours on your job sheet.</p>}
      </Card>
      {helping && (
        <Card className="mb-4 border-white/15 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">You are the second engineer</p>
          <p className="mt-1.5 text-sm leading-relaxed text-white/75">{lead?.full_name || 'The lead engineer'} leads this job and files the report and job sheet. Your hours go on their sheet, and your pay releases when the customer pays - nothing for you to fill in.</p>
        </Card>
      )}

      {visits.length > 0 && <DaysList visits={visits} />}

      {canArrive && !helping && <Button size="lg" className="w-full" onClick={() => clockOn(job.id, profile.id)}>{continuing ? `Start day ${dayNo} - I'm on site` : "I'm on site"}</Button>}
      {clock && <RunningClock entry={clock} />}

      {!helping && (onSite || report || visits.length > 0) && (
        <div className="mt-3 space-y-2">
          <Card as={Link} to={`/field/job/${job.id}/report`} className="block p-4 active:bg-white/10">
            <div className="flex items-center gap-3">
              <FileIcon width="22" height="22" className="accent" />
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold text-white">{division.settings.report_label}</p>
                <p className="text-xs text-white/45">{report?.submitted_at ? 'Filed - tap to review or amend' : multiDay ? 'The findings for the customer - must be filed before the job is finished' : 'Step 1 - the findings for the customer'}</p>
              </div>
              <span className={report?.submitted_at ? 'accent text-sm font-bold' : 'text-white/30'}>{report?.submitted_at ? '✓' : '→'}</span>
            </div>
          </Card>
          {sheetToday && (
            <Card as={Link} to={`/field/job/${job.id}/sheet`} className="block p-4 active:bg-white/10">
              <div className="flex items-center gap-3">
                <FileIcon width="22" height="22" className="accent" />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-white">Day {sheetDay} job sheet{lastVisit.continues ? (lastVisit.next_date ? ` - return requested ${fmtDay(lastVisit.next_date).toLowerCase()}` : ' - job continues') : ' - job finished'}</p>
                  <p className="text-xs text-white/45">Hours, gas, materials, second engineer, your pay - submitted, tap to review or amend</p>
                </div>
                <span className="accent text-sm font-bold">✓</span>
              </div>
            </Card>
          )}
        </div>
      )}
      {onSite && !helping && !sheetToday && (
        <Card className="mt-3 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">End of day {dayNo} - pick one</p>
          <div className="mt-3 grid gap-2">
            {reportDone ? (
              <Link to={`/field/job/${job.id}/sheet?end=finish`} className="accent-bg accent-border flex min-h-14 flex-col items-center justify-center rounded-xl border px-4 text-center text-black">
                <span className="text-base font-bold">Job finished</span>
              </Link>
            ) : (
              <div aria-disabled="true" className="flex min-h-14 flex-col items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] px-4 text-center text-white/35">
                <span className="text-base font-bold">Job finished</span>
                <span className="text-[11px]">{report?.submitted_at ? 'Fill in the remedial works on the report first' : 'File the Leak Detection Report first'}</span>
              </div>
            )}
            <Link to={`/field/job/${job.id}/sheet?end=continue`} className="flex min-h-14 flex-col items-center justify-center rounded-xl border border-white/15 bg-white/5 px-4 text-center text-white active:bg-white/10">
              <span className="text-base font-bold">Request a return visit</span>
            </Link>
          </div>
        </Card>
      )}
      <div className="mt-4"><Notes job={job} compact /></div>

      {!helping && report?.submitted_at && visits.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link to={`/doc/report/${job.id}`} className="flex min-h-11 items-center justify-center rounded-xl border border-white/15 text-sm font-semibold text-white/80 active:bg-white/10">View report</Link>
          <button onClick={() => openPdf(reportPdfUrl(job.id), `/doc/report/${job.id}`)} className="flex min-h-11 items-center justify-center rounded-xl border border-white/15 text-sm font-semibold text-white/80 active:bg-white/10">PDF</button>
        </div>
      )}
      {!helping && visits.length > 0 && <AfterSubmit job={job} report={report} visits={visits} />}
    </>
  )
}

// Every day on the job so far - one job sheet each. The engineer who filed a
// day can open it again and amend it until the customer has paid for it.
function DaysList({ visits }) {
  const s = useStore()
  const { profile } = useAuth()
  return (
    <Card className="mb-4 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">{visits.length > 1 || visits[visits.length - 1].continues ? 'Job sheets - one per day' : 'Job sheet'}</p>
      <ul className="mt-2 divide-y divide-white/10">
        {visits.map((v) => {
          const inv = invoiceOfVisit(s, v)
          const mate = v.helper_id ? personById(s, v.helper_id) : null
          const mine = v.profile_id === profile.id, locked = inv?.status === 'paid'
          const body = (
            <>
              <div className="flex items-baseline justify-between">
                <span className="font-semibold text-white/85">Day {v.day_no} · {fmtDay(v.date)}</span>
                <span className="tabular text-white/60">{v.hours + (v.ooh_hours || 0)} hr{mate ? ` + ${mate.full_name.split(' ')[0]} ${v.helper_hours + (v.helper_ooh_hours || 0)} hr` : ''}{v.tracer_bottles ? ` · gas x${v.tracer_bottles}` : v.tracer_gas ? ' · gas' : ''}</span>
              </div>
              {v.summary && <p className="mt-0.5 text-xs text-white/50">{v.summary}</p>}
              <p className="mt-0.5 text-[11px] text-white/40">
                {v.continues ? (v.next_date ? `Return requested ${fmtDay(v.next_date).toLowerCase()}` : 'Job continued') : 'Job finished'}
                {inv ? ` · ${inv.number} ${inv.status === 'paid' ? 'paid' : 'unpaid'}` : ' · not invoiced yet'}
                {mine && <span className={locked ? ' text-white/30' : ' accent'}>{locked ? ' · paid, locked' : ' · tap to open or amend'}</span>}
              </p>
            </>
          )
          return (
            <li key={v.id} className="text-sm">
              {mine && !locked ? <Link to={`/field/job/${v.job_id}/sheet?visit=${v.id}`} className="block py-2.5 active:bg-white/5">{body}</Link> : <div className="py-2.5">{body}</div>}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

// What happened after the engineer submitted - so they can see the system
// did its part and nothing is waiting on them. One block per invoice: a
// multi-day job has one for each day unless the office agreed a single one.
function AfterSubmit({ job, report, visits }) {
  const s = useStore()
  const { profile } = useAuth()
  const [confirm, setConfirm] = useState(null)
  const [receipt, setReceipt] = useState([])
  const division = divisionById(s, job.division_id)
  const invs = invoicesFor(s, job.id).filter((i) => i.status !== 'draft')
  const unpaid = invs.filter((i) => i.status === 'raised')
  const pays = payItemsFor(s, job.id).filter((p) => p.profile_id === profile.id)
  const payTotal = pays.reduce((t, p) => t + p.total, 0)
  const payDue = pays.filter((p) => p.status !== 'held').reduce((t, p) => t + p.total, 0)
  const last = visits[visits.length - 1]
  const jobDone = !['booked', 'on_site'].includes(job.status)
  const singleAtEnd = job.invoice_each_day === false
  const steps = [
    { done: Boolean(report?.submitted_at), label: report?.submitted_at ? 'Report filed' : 'Report - file it before the job is finished' },
    { done: true, label: visits.length > 1 || last.continues ? `${visits.length} day${visits.length === 1 ? '' : 's'} submitted` : 'Job sheet submitted' },
    ...(!jobDone ? [{ done: false, label: job.return_requested ? `Return requested for ${job.return_date ? fmtDay(job.return_date).toLowerCase() : 'a date'}${job.return_time ? ` at ${job.return_time}` : ''} - the office books it in` : job.scheduled_date ? `Return booked ${fmtDay(job.scheduled_date).toLowerCase()}${job.scheduled_time ? ` at ${job.scheduled_time}` : ''}` : 'Return visit' }] : []),
    { done: invs.length > 0, label: invs.length ? (invs.length === 1 ? 'Invoice sent to the customer' : `${invs.length} invoices sent to the customer`) : singleAtEnd ? 'One invoice at the end of the job - as agreed' : 'Invoice' },
    { done: invs.length > 0 && unpaid.length === 0, label: invs.length && !unpaid.length ? 'Customer paid' : unpaid.length ? `Waiting for the customer to pay ${unpaid.length === 1 ? '' : `${unpaid.length} invoices`}`.trim() : 'Customer payment' },
    { done: Boolean(report?.sent_at), label: report?.sent_at ? 'Report emailed to the customer' : 'Report emails itself once the job is done and paid' },
    { done: pays.length > 0 && payDue === payTotal, label: pays.length ? (payDue === payTotal ? `Your £${payTotal.toFixed(2)} is in the next pay run` : `Your £${payTotal.toFixed(2)} releases as the customer pays${payDue ? ` (£${payDue.toFixed(2)} released so far)` : ''}`) : 'Pay' },
  ]
  return (
    <Card className="mt-3 p-4">
      {invs.map((inv) => {
        const t = invoiceTotals(inv, division?.vat_rate)
        const paid = inv.status === 'paid'
        const v = visits.find((x) => x.id === inv.visit_id)
        return (
          <div key={inv.id} className="mb-4 rounded-xl border border-white/10 bg-white/[0.04] p-3">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-white/35">Invoice {inv.number}{v && (visits.length > 1 || last.continues) ? ` · day ${v.day_no}` : ''}{paid ? ' · paid' : ''}</p>
            <div className="space-y-1 text-sm">
              {inv.lines.map((l, i) => <div key={i} className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate text-white/60">{l.description}{l.qty !== 1 || l.unit === 'hr' ? ` · ${l.qty} ${l.unit}` : ''}</span><span className="shrink-0 tabular text-white/80">{formatGBP(l.qty * l.unit_price)}</span></div>)}
              <div className="flex items-baseline justify-between text-white/50"><span>VAT</span><span className="tabular">{formatGBP(t.vat)}</span></div>
            </div>
            <div className="mt-2 flex items-baseline justify-between border-t border-white/10 pt-2"><span className="text-sm font-bold text-white">{paid ? 'Paid' : 'Customer total'}</span><span className="accent text-xl font-extrabold tabular">{formatGBP(t.total)}</span></div>
            <Link to={`/doc/invoice/${job.id}/${inv.id}`} className="mt-2 block text-center text-xs text-white/50 underline-offset-2 hover:underline">Show the customer the invoice</Link>
            {paid ? null : confirm !== inv.id ? (
              <Button className="mt-3 w-full" onClick={() => setConfirm(inv.id)}>Customer paid by card machine</Button>
            ) : (
              <div className="mt-3 space-y-2">
                <p className="text-xs text-white/60">Take a photo of the card machine receipt for {formatGBP(t.total)}, then confirm.</p>
                <PhotoPicker step="card_receipt" photos={receipt} onChange={setReceipt} max={1} />
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="ghost" onClick={() => { setConfirm(null); setReceipt([]) }}>Not yet</Button>
                  <Button disabled={!receipt.length} onClick={() => { markPaid(inv.id, profile.id, 'card_machine', { receipt: receipt[0] }); setConfirm(null); setReceipt([]) }}>Yes, paid</Button>
                </div>
              </div>
            )}
            {!paid && <p className="mt-2 text-[11px] text-white/40">Or they can pay by the link they've been sent - nothing to do.</p>}
          </div>
        )
      })}
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">{jobDone && invs.length && !unpaid.length ? 'All done' : jobDone ? 'Nothing else to do here' : 'So far'}</p>
      <ul className="space-y-1.5">
        {steps.map((st) => (
          <li key={st.label} className={`flex items-center gap-2 text-sm ${st.done ? 'text-white/80' : 'text-white/35'}`}>
            <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${st.done ? 'accent-bg text-black' : 'border border-white/20'}`}>{st.done ? '✓' : ''}</span>
            {st.label}
          </li>
        ))}
      </ul>
    </Card>
  )
}

// "On site since 08:34 · 1h 15m" - the open time entry, ticking.
function RunningClock({ entry }) {
  const [now, setNow] = useState(nowHHMM)
  useEffect(() => {
    const t = setInterval(() => setNow(nowHHMM()), 30000)
    return () => clearInterval(t)
  }, [])
  const h = hoursBetween(entry.start, now)
  const hh = Math.floor(h); const mm = Math.round((h - hh) * 60)
  return (
    <Card className="mb-3 mt-3 flex items-center justify-between p-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">On site since</p>
        <p className="text-base font-bold tabular text-white">{entry.start}</p>
      </div>
      <p className="accent text-2xl font-extrabold tabular">{hh}h {String(mm).padStart(2, '0')}m</p>
    </Card>
  )
}

// A works job (Property Care): the scope, what should be on site, the days
// so far, and the two buttons that matter - start the day, log the day.
function WorksJob({ job, division, visits, profile, s }) {
  const clock = openEntryFor(s, job.id, profile.id)
  const lead = job.assigned_to === profile.id
  const mats = orderListFor(s, job.id)
  const done = ['works_complete', 'paid', 'lost'].includes(job.status)
  const today = todayISO()
  const loggedToday = visits.some((v) => v.date === today && v.profile_id === profile.id)
  const end = worksEnd(job)
  return (
    <>
      <Link to="/field/jobs" className="mb-3 inline-block text-sm text-white/45">← My jobs</Link>
      <h1 className="text-xl font-extrabold text-white">{job.customer_name}</h1>
      <p className="text-sm text-white/40">{job.job_number} · {division.name}</p>
      <div className="mb-4 mt-2 flex items-center gap-2"><StatusBadge slug={division.slug} status={job.status} /><Pill tone="accent">{job.percent_complete || 0}% done</Pill></div>
      <Card className="mb-3 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Address</p>
        <p className="mt-1 text-base text-white/85">{job.address}</p>
        <p className="accent text-base font-bold">{job.postcode}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${job.address}, ${job.postcode}`)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm font-semibold text-white/80 active:bg-white/10"><PinIcon width="16" height="16" /> Navigate</a>
          <a href={`tel:${(job.customer_phone || '').replace(/\s/g, '')}`} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 text-sm font-semibold text-white/80 active:bg-white/10"><PhoneIcon width="16" height="16" /> Call</a>
        </div>
        {job.scheduled_date && <p className="mt-3 text-sm text-white/50">{fmtDay(job.scheduled_date)}{job.works_days > 1 ? ` to ${fmtDay(end)} · ${job.works_days} days` : ''}{job.scheduled_time ? ` · from ${job.scheduled_time}` : ''}</p>}
        {!lead && <p className="mt-1 text-xs text-white/45">{personById(s, job.assigned_to)?.full_name || 'The lead'} leads this job and logs the days; your hours go on their log.</p>}
      </Card>
      {!done && lead && (
        <div className="mb-4 grid gap-2">
          {!clock && !loggedToday && <Button size="lg" className="w-full" onClick={() => clockOn(job.id, profile.id)}>{visits.length ? `Start day ${visits.length + 1} - I'm on site` : "Start the job - I'm on site"}</Button>}
          {clock && <RunningClock entry={clock} />}
          {(clock || !loggedToday) && <Link to={`/field/job/${job.id}/works`} className={`${clock ? 'accent-bg text-black' : 'border border-white/15 text-white'} flex min-h-12 items-center justify-center rounded-xl px-4 text-center text-base font-bold`}>{clock ? 'End of day - log it' : 'Log a day without clocking on'}</Link>}
          {loggedToday && !clock && <p className="text-center text-xs text-white/45">Today is logged. Clock on again if you go back.</p>}
        </div>
      )}
      <Card className="mb-3 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Scope of works</p>
        {(job.scope || []).length ? <ul className="mt-1.5 space-y-1.5">{job.scope.map((l, i) => <li key={i} className="text-sm text-white/80">{l.description}{l.spec && <span className="block text-xs text-white/45">{l.spec}</span>}<span className="text-xs text-white/40"> · {l.qty} {l.unit}</span></li>)}</ul> : <p className="mt-1 text-sm text-white/50">{job.reported || 'No scope on the job yet - ask the office.'}</p>}
        {job.reported && (job.scope || []).length > 0 && <p className="mt-2 text-xs text-white/45">{job.reported}</p>}
      </Card>
      {job.pc_job_id && <CrewSurveyCard job={job} />}
      {mats.length > 0 && (
        <Card className="mb-3 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Materials</p>
          <ul className="mt-1.5 space-y-1">{mats.map((m) => <li key={m.id} className="flex items-baseline justify-between gap-2 text-sm"><span className="text-white/80">{m.qty} × {m.description}</span><Pill tone={ORDER_STATUS.find(([k]) => k === m.status)?.[2] || 'grey'}>{ORDER_STATUS.find(([k]) => k === m.status)?.[1]}</Pill></li>)}</ul>
          {mats.some((m) => m.status !== 'on_site') && <p className="mt-2 text-xs text-amber-200/80">Not everything is on site yet - check with the office before you set off.</p>}
        </Card>
      )}
      {visits.length > 0 && (
        <Card className="mb-3 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Days so far</p>
          <ul className="mt-1.5 divide-y divide-white/10">{visits.map((v) => <li key={v.id} className="py-2 text-sm"><div className="flex justify-between"><span className="font-semibold text-white/85">Day {v.day_no} · {fmtDay(v.date)}</span><span className="tabular text-white/60">{v.hours} hr · {v.percent_complete ?? 0}%</span></div>{v.summary && <p className="mt-0.5 text-xs text-white/50">{v.summary}</p>}</li>)}</ul>
        </Card>
      )}
      <div className="mt-4"><Notes job={job} compact /></div>
    </>
  )
}
