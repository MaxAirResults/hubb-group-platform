import { useState } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import { useStore, closeJob, CLOSE_REASONS, setStage, deleteJob, setReported, raiseInvoice, markPaid, deleteTimeEntry, deleteMaterial, sendTemplate, setInvoiceEachDay } from '../../data/store'
import { jobById, divisionById, personById, reportFor, invoicesFor, invoiceTotals, activityFor, integrationsIn, timeEntriesFor, materialsFor, jobCosts, materialSell, messagesFor, photosFor, visitsFor, invoiceOfVisit, isContinuing, payItemsFor } from '../../data/queries'
import { useAuth } from '../../context/AuthContext'
import { boardStages, isInvoiceable } from '../../lib/status'
import { fmtDay, fmtWhen } from '../../lib/dates'
import { TimeEntryModal, MaterialModal } from '../../components/CostModals'
import { openPdf, reportPdfUrl } from '../../lib/api'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Button, Pill, KV, Empty } from '../../components/ui'
import TaskModal from '../../components/TaskModal'
import StatusBadge from '../../components/StatusBadge'
import Priority from '../../components/Priority'
import DispatchModal from '../../components/DispatchModal'
import EditVisitModal from '../../components/EditVisitModal'
import WorksPanel from '../../components/WorksPanel'
import HandoverChecklist from '../../components/HandoverChecklist'
import GuaranteeCard from '../../components/GuaranteeCard'
import { isWorks } from '../../lib/status'
import Notes from '../../components/Notes'
import { PhoneIcon, FileIcon } from '../../components/icons'
import { REPORT_LABELS, OPTIONS } from '../field/report/leakReportSchema'

export default function JobDetail() {
  const { id } = useParams()
  const s = useStore()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const job = jobById(s, id)
  const [tab, setTab] = useState('overview')
  const [dispatch, setDispatch] = useState(false)
  const [taskOpen, setTaskOpen] = useState(false)
  const [closing, setClosing] = useState(false)

  if (!job) return <Card><Empty>That job doesn't exist. <Link to="/office/jobs" className="accent">All jobs</Link></Empty></Card>

  const division = divisionById(s, job.division_id)
  const who = personById(s, job.assigned_to)
  const report = reportFor(s, job.id)
  const invoices = invoicesFor(s, job.id)
  const raised = invoices.filter((i) => i.status === 'raised')
  const visits = visitsFor(s, job.id)
  const stages = boardStages(division.slug)
  const at = stages.findIndex((x) => x.key === job.status)
  const terminal = ['paid', 'cancelled', 'lost'].includes(job.status)

  const works = isWorks(division.slug)
  const TABS = works ? [['overview', 'Overview'], ['messages', 'Messages'], ['activity', 'Activity']] : [
    ['overview', 'Overview'],
    ['report', division.settings.report_label],
    ['costs', 'Time & costs'],
    ['invoice', 'Invoice'],
    ['messages', 'Messages'],
    ['activity', 'Activity'],
  ]

  // What the office can do right now, driven by the stage.
  const actions = []
  actions.push(<Button key="task" variant="ghost" onClick={() => setTaskOpen(true)}>Add to To do</Button>)
  if (works && !terminal && !job.assigned_to) actions.push(<Button key="book" onClick={() => setDispatch(true)}>Book the crew</Button>)
  if (works && !terminal && job.assigned_to) actions.push(<Button key="re" variant="ghost" onClick={() => setDispatch(true)}>Change crew or dates</Button>)
  if (!works && job.status === 'booked' && !job.assigned_to) actions.push(<Button key="assign" onClick={() => setDispatch(true)}>Assign an engineer</Button>)
  if (!works && ['booked', 'on_site'].includes(job.status) && job.assigned_to) actions.push(<Button key="re" variant="ghost" onClick={() => setDispatch(true)}>{job.status === 'on_site' ? 'Second engineer / move' : 'Reassign or move'}</Button>)
  if (!works && ['booked', 'on_site'].includes(job.status)) actions.push(<Button key="close" variant="ghost" onClick={() => setClosing(true)}>Close job…</Button>)
  if (raised.length === 1) actions.push(<Button key="paid" onClick={() => markPaid(raised[0].id, profile.id, 'manual')} title="Bank transfer or card machine received">Mark {raised[0].number} as paid</Button>)
  if (raised.length > 1) actions.push(<Button key="paid" onClick={() => setTab('invoice')}>{raised.length} invoices unpaid</Button>)
  const isAdmin = profile?.is_group_owner || s.members.some((m) => m.profile_id === profile?.id && m.division_id === division.id && m.role === 'admin')
  const canRemove = ['cancelled', 'lost'].includes(job.status) && !invoices.some((i) => i.status === 'paid') && isAdmin
  if (canRemove) actions.push(<Button key="remove" variant="subtle" onClick={async () => {
    if (!window.confirm(`Remove ${job.job_number} (${job.customer_name}) from the system for good? This cannot be undone.`)) return
    try { await deleteJob(job.id); navigate('/office/jobs') } catch (e) { window.alert(e.message) }
  }}>Remove from the system</Button>)
  if (!terminal) actions.push(<Button key="cancel" variant="subtle" onClick={() => setStage(job.id, division.slug === 'property_care' ? 'lost' : 'cancelled', profile.id, 'Cancelled')}>Cancel job</Button>)

  return (
    <>
      <PageHeader
        title={job.customer_name}
        subtitle={`${job.job_number} · ${job.address}, ${job.postcode}`}
        actions={actions}
      />
      {taskOpen && <TaskModal divisionId={division.id} preset={{ customer_name: job.customer_name, job_kind: 'works', job_id: job.id }} onClose={() => setTaskOpen(false)} />}
      {closing && <CloseJobModal job={job} onClose={() => setClosing(false)} onDone={async (reason, note) => { await closeJob(job.id, reason, profile.id, note); setClosing(false) }} />}

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Pill tone="accent">{division.name}</Pill>
        <StatusBadge slug={division.slug} status={job.status} />
        {isContinuing(s, job) && <Pill tone="accent">Day {visits.length + 1}</Pill>}
        <Priority value={job.priority} className="px-2 py-1" />
        <span className="text-xs text-white/35">{job.source}{job.ghl_appointment_id ? ' · booked in GHL' : ' · booked by hand'}</span>
      </div>

      {/* Stage rail */}
      <Card className="mb-6 overflow-x-auto p-3">
        <div className="flex min-w-max items-center gap-1.5">
          {stages.map((st, i) => (
            <div key={st.key} className="flex items-center gap-1.5">
              <span className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                i === at ? 'accent-bg text-black' : i < at ? 'bg-white/10 text-white/70' : 'text-white/30'}`}>
                {st.label}
              </span>
              {i < stages.length - 1 && <span className="text-white/15">→</span>}
            </div>
          ))}
        </div>
      </Card>

      <div className="mb-5 flex gap-1 overflow-x-auto border-b border-white/10">
        {TABS.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition ${tab === k ? 'accent-border text-white' : 'border-transparent text-white/45 hover:text-white/70'}`}>
            {label}
          </button>
        ))}
      </div>

      {job.return_requested && (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-amber-500/25 bg-amber-500/5 p-4">
          <div>
            <p className="text-sm font-semibold text-amber-200">Return visit requested by {who?.full_name || 'the engineer'} for {job.return_date ? fmtDay(job.return_date) : 'a date'}{job.return_time ? ` at ${job.return_time}` : ''}</p>
            <p className="text-xs text-white/50">Not on the schedule yet. Agree the slot with the customer, then book it in.</p>
          </div>
          <Button size="sm" onClick={() => setDispatch(true)}>Book the return visit</Button>
        </Card>
      )}
      {tab === 'overview' && <Overview job={job} who={who} division={division} visits={visits} isAdmin={isAdmin} onReschedule={() => setDispatch(true)} works={works} />}
      {tab === 'report' && <Report job={job} report={report} division={division} visits={visits} by={personById(s, report?.by)} />}
      {tab === 'costs' && <Costs job={job} division={division} />}
      {tab === 'invoice' && <Invoices job={job} invoices={invoices} visits={visits} division={division} xero={integrationsIn(s, division.id).find((i) => i.provider === 'xero')} onRaise={() => raiseInvoice(job.id, profile.id)} onPaid={(inv) => markPaid(inv.id, profile.id, 'manual')} />}
      {tab === 'messages' && <Messages job={job} division={division} />}
      {tab === 'activity' && <Activity items={activityFor(s, job.id)} />}

      {dispatch && <DispatchModal key={job.status} job={job} open onClose={() => setDispatch(false)} />}
    </>
  )
}

function Overview({ job, who, division, visits, isAdmin, onReschedule, works }) {
  const [editDay, setEditDay] = useState(null)
  const s = useStore()
  const { profile } = useAuth()
  const open = ['booked', 'on_site'].includes(job.status)
  const daily = job.invoice_each_day !== false
  const tm = division.settings.billing === 'time_and_materials'
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="p-5 lg:col-span-2">
        <Reported job={job} byId={profile.id} />
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <KV label="Property">{job.address}, {job.postcode}</KV>
          <KV label={works ? 'Works start' : 'Booked'}>
            {job.scheduled_date ? `${fmtDay(job.scheduled_date)}${job.scheduled_time ? ` at ${job.scheduled_time}` : ''}${works && job.works_days > 1 ? ` · ${job.works_days} days` : ''}` : job.return_requested ? 'Return visit not booked yet' : works ? 'No date yet' : 'Not yet'}
            {job.status === 'booked' && <button onClick={onReschedule} className="accent ml-2 text-xs font-semibold">change</button>}
          </KV>
          <KV label={works ? 'Crew' : division.settings.field_label}>{who ? <Link to={`/office/person/${who.id}`} className="hover:underline">{who.full_name}</Link> : <span className="text-amber-300">{works ? 'Not booked yet' : 'Unassigned'}</span>}</KV>
          {job.helper_id && <KV label="Second engineer"><Link to={`/office/person/${job.helper_id}`} className="hover:underline">{personById(s, job.helper_id)?.full_name}</Link></KV>}
          <KV label="Arrived here">{fmtWhen(job.created_at)}</KV>
        </div>
        {!works && <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">GoHighLevel</p>
          {job.ghl_appointment_id ? (
            <p className="mt-1 text-xs text-white/60">
              Synced from the {division.name} sub-account {fmtWhen(job.synced_at).toLowerCase()} · contact <span className="font-mono text-white/80">{job.ghl_contact_id}</span> · appointment <span className="font-mono text-white/80">{job.ghl_appointment_id}</span>.
              Stage changes here update the job in the app; GHL keeps the booking and the invoice.
            </p>
          ) : (
            <p className="mt-1 text-xs text-white/60">Keyed in by hand - not linked to a GHL contact yet.</p>
          )}
        </div>}
      </Card>
      <Card className="p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Contact</h3>
        <p className="text-sm font-semibold text-white">{job.customer_name}</p>
        <p className="mt-2 flex items-center gap-2 text-sm text-white/70"><PhoneIcon width="15" height="15" className="text-white/40" />{job.customer_phone}</p>
        <p className="mt-1 truncate text-sm text-white/70">{job.customer_email || '-'}</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <a href={`tel:${(job.customer_phone || '').replace(/\s/g, '')}`} className="inline-flex min-h-10 items-center justify-center rounded-xl border border-white/15 text-sm font-semibold text-white/80 hover:bg-white/5">Call</a>
          <a href={`https://wa.me/${(job.customer_phone || '').replace(/\D/g, '').replace(/^0/, '44')}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center rounded-xl border border-white/15 text-sm font-semibold text-white/80 hover:bg-white/5">WhatsApp</a>
        </div>
        <p className="mt-3 text-[11px] text-white/35">Automatic messages go through {division.name}'s own GHL sub-account - see the Messages tab.</p>
      </Card>
      {tm && (
        <Card className="p-5 lg:col-span-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-white">Days on site {visits.length > 0 && <span className="ml-1 font-normal text-white/40">{visits.length}</span>}</h3>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-white/45">Invoicing:</span>
              {[[true, 'Every day'], [false, 'One invoice at the end']].map(([v, l]) => (
                <button key={String(v)} disabled={!open} onClick={() => daily !== v && setInvoiceEachDay(job.id, v, profile.id)}
                  className={`rounded-full border px-3 py-1 font-semibold transition disabled:opacity-60 ${daily === v ? 'accent-bg border-transparent text-black' : 'border-white/15 text-white/60 hover:bg-white/5'}`}>{l}</button>
              ))}
            </div>
          </div>
          {!daily && <p className="mb-3 text-xs text-amber-200/80">Agreed with the customer: nothing is invoiced until the engineer marks the job complete, then one invoice covers every day.</p>}
          {visits.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-[11px] font-semibold uppercase tracking-wider text-white/35">
                <th className="py-2 text-left">Day</th><th className="py-2 text-left">Engineer</th><th className="py-2 text-left">What was done</th><th className="py-2 text-right">Hours</th><th className="py-2 text-right">Invoice</th>
              </tr></thead>
              <tbody>
                {visits.map((v) => {
                  const inv = invoiceOfVisit(s, v)
                  return (
                    <tr key={v.id} className="border-t border-white/5 align-top">
                      <td className="py-2.5 pr-3 whitespace-nowrap text-white/80">Day {v.day_no} · {fmtDay(v.date)}<br /><span className="text-[11px] text-white/40">{v.arrived_at}-{v.left_at}{v.tracer_bottles ? ` · gas x${v.tracer_bottles}` : v.tracer_gas ? ' · gas' : ''}</span></td>
                      <td className="py-2.5 pr-3 text-white/60">{personById(s, v.profile_id)?.full_name}{v.helper_id && <span className="block text-[11px] text-white/40">+ {personById(s, v.helper_id)?.full_name} · {v.helper_hours} hr</span>}
                        {isAdmin && <button onClick={() => setEditDay(v)} className="block text-[11px] font-semibold accent hover:underline">{v.helper_id ? 'Edit' : 'Add second engineer'}</button>}</td>
                      <td className="py-2.5 pr-3 text-white/70">{v.summary || '-'}{v.continues && v.next_date && <span className="block text-[11px] text-amber-200/80">Return {fmtDay(v.next_date).toLowerCase()}{v.next_time ? ` at ${v.next_time}` : ''}</span>}</td>
                      <td className="py-2.5 text-right tabular text-white">{v.hours}{v.ooh_hours > 0 && <span className="block text-[11px] text-white/40">+ {v.ooh_hours} OOH</span>}</td>
                      <td className="py-2.5 text-right">{inv ? <Link to={`/doc/invoice/${job.id}/${inv.id}`} className="accent text-xs font-semibold hover:underline">{inv.number}<span className="block text-[11px] font-normal text-white/40">{inv.status === 'paid' ? 'paid' : 'unpaid'}</span></Link> : <span className="text-[11px] text-white/35">{daily ? '-' : 'at the end'}</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : <p className="text-xs text-white/35">No job sheet submitted yet. The engineer submits one at the end of each day on site and says whether the job is complete or continuing.</p>}
        </Card>
      )}
      {tm && visits.length > 0 && <div className="lg:col-span-3"><Crew job={job} division={division} visits={visits} isAdmin={isAdmin} onEdit={setEditDay} /></div>}
      {works && <WorksPanel job={job} division={division} isAdmin={isAdmin} onBook={onReschedule} />}
      {works && job.pc_job_id && <HandoverChecklist key={job.id} job={job} canEdit />}
      {works && job.pc_job_id && <GuaranteeCard job={job} />}
      <div className="lg:col-span-3"><Notes job={job} /></div>
      {editDay && <EditVisitModal key={editDay.id} visit={editDay} divisionId={job.division_id} open onClose={() => setEditDay(null)} />}
    </div>
  )
}

// Every person on every day of the job, with their hours at each rate and
// what the day pays them, then the job as a whole: what the customer was
// charged, what the crew is paid, what stays with HUBB.
function Crew({ job, division, visits, isAdmin, onEdit }) {
  const s = useStore()
  const pays = payItemsFor(s, job.id)
  const c = jobCosts(s, job)
  const payFor = (v, id) => pays.find((p) => p.visit_id === v.id && p.profile_id === id)
  const rows = visits.flatMap((v) => {
    const out = [{ v, id: v.profile_id, role: 'Lead', h: v.hours, ooh: v.ooh_hours || 0, bottles: v.tracer_bottles || (v.tracer_gas ? 1 : 0), pay: payFor(v, v.profile_id) }]
    if (v.helper_id) out.push({ v, id: v.helper_id, role: v.helper_pay_type === 'day_rate' ? 'Labourer · day rate' : 'Second engineer', h: v.helper_hours || 0, ooh: v.helper_ooh_hours || 0, bottles: 0, pay: payFor(v, v.helper_id) })
    return out
  })
  const people = [...new Set(rows.map((r) => r.id))].map((id) => ({ id, name: personById(s, id)?.full_name || 'Unknown',
    h: rows.filter((r) => r.id === id).reduce((t, r) => t + r.h, 0), ooh: rows.filter((r) => r.id === id).reduce((t, r) => t + r.ooh, 0),
    pay: rows.filter((r) => r.id === id).reduce((t, r) => t + (r.pay?.total || 0), 0), days: rows.filter((r) => r.id === id).length }))
  const totalPay = pays.reduce((t, p) => t + p.total, 0)
  const tone = { held: 'amber', due: 'green', approved: 'green', paid: 'grey' }
  const label = { held: 'held until paid', due: 'due', approved: 'approved', paid: 'paid' }
  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-bold text-white">Crew &amp; pay</h3>
        <p className="text-[11px] text-white/35">Per person per day: hours at rate 1 and rate 2, their share of the gas, materials they get back, and the day's pay. Edit a day to change who was there, split the gas or say who paid for what.</p>
      </div>
      <table className="w-full text-sm">
        <thead><tr className="text-[11px] font-semibold uppercase tracking-wider text-white/35">
          <th className="py-2 text-left">Day</th><th className="py-2 text-left">Who</th><th className="py-2 text-right">Rate 1</th><th className="py-2 text-right">Rate 2</th><th className="py-2 text-right">Gas</th><th className="py-2 text-right">Materials</th><th className="py-2 text-right">Pay</th><th className="py-2 text-right"></th>
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.v.id}-${r.id}`} className={`align-top ${r.role === 'Lead' ? 'border-t border-white/10' : ''}`}>
              <td className="py-2 pr-3 whitespace-nowrap text-white/70">{r.role === 'Lead' ? <>Day {r.v.day_no}<span className="block text-[11px] text-white/40">{fmtDay(r.v.date)}</span></> : ''}</td>
              <td className="py-2 pr-3 text-white">{personById(s, r.id)?.full_name || <span className="text-amber-300">Engineer unknown</span>}<span className="block text-[11px] text-white/40">{r.role}{r.v.helper_pay_type === 'day_rate' && r.role !== 'Lead' && r.v.helper_day_rate ? ` £${r.v.helper_day_rate}` : ''}</span></td>
              <td className="py-2 text-right tabular text-white/80">{r.h || '-'}</td>
              <td className="py-2 text-right tabular text-white/80">{r.ooh || '-'}</td>
              <td className="py-2 text-right tabular text-white/80">{r.pay?.gas ? <>{formatGBP(r.pay.gas)}{r.v.helper_id && r.v.helper_gas_pct ? <span className="block text-[11px] text-white/40">{r.role === 'Lead' ? 100 - r.v.helper_gas_pct : r.v.helper_gas_pct}%</span> : null}</> : r.bottles ? <span className="text-white/40">x{r.bottles}</span> : '-'}</td>
              <td className="py-2 text-right tabular text-white/80">{r.pay?.materials ? formatGBP(r.pay.materials) : '-'}</td>
              <td className="py-2 text-right tabular text-white">{r.pay ? <>{formatGBP(r.pay.total)}<span className="block"><Pill tone={tone[r.pay.status] || 'grey'}>{label[r.pay.status] || r.pay.status}</Pill></span></> : <span className="text-white/35">-</span>}</td>
              <td className="py-2 pl-3 text-right">{isAdmin && r.role === 'Lead' && <button onClick={() => onEdit(r.v)} className="text-[11px] font-semibold accent hover:underline">Edit</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 grid gap-4 border-t border-white/10 pt-4 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-white/35">Per person</p>
          {people.map((p) => (
            <p key={p.id} className="flex justify-between text-sm text-white/80"><span>{p.name} <span className="text-white/40">· {p.days} day{p.days === 1 ? '' : 's'} · {p.h}{p.ooh ? ` + ${p.ooh} OOH` : ''} hr</span></span><span className="tabular text-white">{formatGBP(p.pay)}</span></p>
          ))}
        </div>
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-white/35">The job</p>
          <p className="flex justify-between text-sm text-white/80"><span>Charged to the customer <span className="text-white/40">ex VAT</span></span><span className="tabular text-white">{formatGBP(c.revenue)}</span></p>
          <p className="flex justify-between text-sm text-white/80"><span>Crew pay</span><span className="tabular text-white">{formatGBP(totalPay)}</span></p>
          {c.materials_cost > 0 && <p className="flex justify-between text-sm text-white/80"><span>Materials at cost</span><span className="tabular text-white">{formatGBP(c.materials_cost)}</span></p>}
          <p className="mt-1 flex justify-between border-t border-white/10 pt-1 text-sm font-semibold text-white"><span>Stays with HUBB</span><span className="tabular">{formatGBP(c.revenue - totalPay - (c.materials_cost || 0))}</span></p>
        </div>
      </div>
    </Card>
  )
}

function Report({ job, report, division, visits, by }) {
  if (!report) {
    return (
      <Card className="p-6">
        <p className="text-sm font-bold text-white">Not filed yet</p>
        <p className="mt-1 text-sm text-white/50">
          The {division.settings.field_label.toLowerCase()} fills this in on site.{' '}
          <Link to={`/field/job/${job.id}/report`} className="accent font-semibold">Open the form</Link> to see what they see.
        </p>
      </Card>
    )
  }
  const L = REPORT_LABELS
  const tick = (v) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v === 'na' ? 'N/A' : '-')
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="p-5 lg:col-span-2">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">{division.settings.report_label}</h3>
          <Pill tone="green">Filed {fmtWhen(report.submitted_at)}{by ? ` by ${by.full_name}` : ''}</Pill>
        </div>
        {report.work_title && <p className="mb-2 text-sm font-bold text-white">{report.work_title}</p>}
        <p className="whitespace-pre-line text-sm leading-relaxed text-white/75">{report.work_description || '-'}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <KV label="Leak">{report.leak_found === 'yes' ? `${L.system[report.system] || ''} · ${report.cause === 'other' ? report.cause_other : L.cause[report.cause] || ''}` : 'Not located'}</KV>
          <KV label="Location">{report.location || '-'}</KV>
          <KV label="Repair completed">{tick(report.repair_completed)} · drying {tick(report.drying_required).toLowerCase()}</KV>
          <KV label="Remedial works">{report.remedial_required || '-'}{report.remedial_estimate ? ` (${report.remedial_estimate})` : ''}</KV>
          <KV label="Property assessment">{OPTIONS.checklist.map((c) => `${c.label.replace(/\?$/, '')}: ${tick(report.checklist?.[c.key])}`).join(' · ')}</KV>
          <KV label={visits.length > 1 ? 'Job sheets' : 'Job sheet'}>{visits.length ? visits.map((v) => `Day ${v.day_no} · ${v.hours + (v.ooh_hours || 0)} hr${v.ooh_hours ? ` (${v.ooh_hours} out of hours)` : ''}${v.tracer_bottles ? ` · tracer gas x${v.tracer_bottles}` : v.tracer_gas ? ' · tracer gas' : ''}`).join(' · ') : <span className="text-amber-300">Not submitted yet - no invoice until it is</span>}</KV>
          <KV label="Materials"><MaterialsSummary jobId={job.id} /></KV>
          {report.office_notes && <div className="sm:col-span-2"><KV label="Notes for the office">{report.office_notes}</KV></div>}
        </div>
        <ReportPhotos jobId={job.id} />
      </Card>
      <Card className="p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Customer PDF</h3>
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
          <FileIcon width="20" height="20" className="shrink-0 text-white/40" />
          <span className="min-w-0 flex-1 truncate text-xs text-white/60">{job.job_number}-report.pdf</span>
        </div>
        <Link to={`/doc/report/${job.id}`} className="mt-3 flex min-h-10 w-full items-center justify-center rounded-xl border border-white/15 text-sm font-semibold text-white/80 hover:bg-white/5">Open the report</Link>
        <Button className="mt-2 w-full" onClick={() => openPdf(reportPdfUrl(job.id), `/doc/report/${job.id}`)}>Download PDF</Button>
        {division.settings.billing === 'time_and_materials' ? (
          report.sent_at
            ? <p className="mt-3 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">Emailed to {report.sent_to || job.customer_email} {fmtWhen(report.sent_at).toLowerCase()} - automatically, on payment.</p>
            : <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">Held. Emails itself to {job.customer_email || 'the customer'} the moment they pay. The engineer's pay releases at the same time.</p>
        ) : null}
        <p className="mt-3 text-[11px] text-white/35">Signed off by {by?.full_name || 'the engineer'}</p>
      </Card>
    </div>
  )
}

function ReportPhotos({ jobId }) {
  const s = useStore()
  const photos = photosFor(s, jobId).filter((p) => !['receipts', 'card_receipt'].includes(p.step))
  return (
    <div className="mt-5">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">Photos {photos.length ? <span className="text-white/60">({photos.length})</span> : ''}</p>
      {photos.length ? (
        <div className="flex flex-wrap gap-2">
          {photos.map((p) => <img key={p.id} src={p.data} alt="" className="h-20 w-20 rounded-xl object-cover" title={p.step} />)}
        </div>
      ) : <p className="text-xs text-white/35">None taken.</p>}
    </div>
  )
}

function Messages({ job, division }) {
  const s = useStore()
  const { profile } = useAuth()
  const list = messagesFor(s, job.id)
  const tpl = division.settings.templates || {}
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <div className="border-b border-white/10 px-5 py-3"><h3 className="text-sm font-bold text-white">Sent to {job.customer_name}</h3></div>
        {list.length ? list.map((m) => (
          <div key={m.id} className="border-b border-white/5 px-5 py-4 last:border-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
              <Pill tone={m.channel === 'email' ? 'accent' : 'green'}>{m.channel === 'email' ? 'Email' : 'WhatsApp'}</Pill>
              <span className="text-white/60">to {m.to}</span>
              <span className="text-white/35">· {fmtWhen(m.at)} · {m.by}</span>
              <span className="ml-auto text-white/35">{m.status}</span>
            </div>
            {m.subject && <p className="text-sm font-semibold text-white">{m.subject}</p>}
            <p className="whitespace-pre-line text-sm leading-relaxed text-white/70">{m.body}</p>
          </div>
        )) : <Empty>Nothing sent yet.</Empty>}
      </Card>
      <Card className="p-5">
        <h3 className="mb-1 text-sm font-bold text-white">Send now</h3>
        <p className="mb-3 text-xs text-white/45">Templates from Settings, filled in for this job.</p>
        <div className="space-y-2">
          {Object.keys(tpl).filter((k) => k !== 'on_the_way').map((k) => (
            <Button key={k} variant="ghost" className="w-full justify-between" onClick={() => sendTemplate(job.id, k, profile.id)}>
              <span className="capitalize">{k.replace(/_/g, ' ')}</span><span className="text-[11px] text-white/40">{tpl[k].channel}</span>
            </Button>
          ))}
        </div>
      </Card>
    </div>
  )
}

function MaterialsSummary({ jobId }) {
  const s = useStore()
  const mats = materialsFor(s, jobId)
  if (!mats.length) return 'None'
  return mats.map((m) => `${m.qty}× ${m.description}`).join(', ')
}

function Costs({ job, division }) {
  const s = useStore()
  const [adding, setAdding] = useState(null)
  const entries = timeEntriesFor(s, job.id)
  const mats = materialsFor(s, job.id)
  const c = jobCosts(s, job)
  const pct = division.settings.materials_markup_pct
  const marginPct = c.revenue ? Math.round((c.margin / c.revenue) * 100) : null
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        <Card>
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
            <h3 className="text-sm font-bold text-white">Time on site <span className="ml-1 font-normal text-white/40">{c.onsite_hours} hr</span></h3>
            <Button size="sm" variant="ghost" onClick={() => setAdding('time')}>Add time</Button>
          </div>
          {entries.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-[11px] font-semibold uppercase tracking-wider text-white/35">
                <th className="px-5 py-2 text-left">Who</th><th className="px-2 py-2 text-left">When</th><th className="px-2 py-2 text-left">What</th><th className="px-2 py-2 text-right">Hours</th><th className="px-5 py-2" />
              </tr></thead>
              <tbody>
                {entries.map((t) => (
                  <tr key={t.id} className="border-t border-white/5">
                    <td className="px-5 py-2.5 text-white/80">{personById(s, t.profile_id)?.full_name}</td>
                    <td className="px-2 py-2.5 text-white/55">{fmtDay(t.date)}{t.start && t.end ? ` · ${t.start}-${t.end}` : t.start ? ` · from ${t.start}` : ''}</td>
                    <td className="px-2 py-2.5 capitalize text-white/55">{t.kind.replace('_', ' ')}{t.out_of_hours ? ' · OOH' : ''}{!t.billable ? ' · not billed' : ''}</td>
                    <td className="px-2 py-2.5 text-right tabular text-white">{t.hours ?? <span className="text-amber-300">on site now</span>}</td>
                    <td className="px-5 py-2.5 text-right"><button onClick={() => deleteTimeEntry(t.id)} className="text-[11px] text-white/25 hover:text-red-300">remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No time logged yet - "I'm on site" starts the clock.</Empty>}
        </Card>

        <Card>
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
            <h3 className="text-sm font-bold text-white">Materials <span className="ml-1 font-normal text-white/40">{formatGBP(c.materials_cost)} at cost</span></h3>
            <Button size="sm" variant="ghost" onClick={() => setAdding('material')}>Add material</Button>
          </div>
          {mats.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-[11px] font-semibold uppercase tracking-wider text-white/35">
                <th className="px-5 py-2 text-left">Item</th><th className="px-2 py-2 text-left">Supplier</th><th className="px-2 py-2 text-right">Qty</th><th className="px-2 py-2 text-right">Cost</th><th className="px-2 py-2 text-right">Sell</th><th className="px-5 py-2" />
              </tr></thead>
              <tbody>
                {mats.map((m) => (
                  <tr key={m.id} className="border-t border-white/5">
                    <td className="px-5 py-2.5 text-white/80">{m.description}</td>
                    <td className="px-2 py-2.5 text-white/55">{m.supplier || '-'}</td>
                    <td className="px-2 py-2.5 text-right tabular text-white/60">{m.qty} × {formatGBP(m.unit_cost)}</td>
                    <td className="px-2 py-2.5 text-right tabular text-white">{formatGBP(m.qty * m.unit_cost)}</td>
                    <td className="px-2 py-2.5 text-right tabular text-white/60">{formatGBP(materialSell(m, division))}</td>
                    <td className="px-5 py-2.5 text-right"><button onClick={() => deleteMaterial(m.id)} className="text-[11px] text-white/25 hover:text-red-300">remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No materials logged.</Empty>}
          {pct == null && mats.length > 0 && <p className="px-5 pb-3 text-[11px] text-amber-300/80">Materials mark-up for {division.name} isn't set - selling at cost until it is.</p>}
          <Receipts jobId={job.id} />
        </Card>
      </div>

      <Card className="p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Margin on this job</h3>
        <dl className="space-y-2 text-sm">
          <Row label="Invoiced, ex VAT" v={c.revenue ? formatGBP(c.revenue) : '-'} />
          {c.pay ? <>
            <Row label="Engineer pay" v={<Pill tone={c.pay.status === 'held' ? 'amber' : c.pay.status === 'paid' ? 'green' : 'accent'}>{c.pay.status === 'held' ? 'held - customer not paid' : c.pay.status}</Pill>} />
            <Row label={`Engineer · ${division.settings.pay.labour_share_pct}% of hours`} v={`− ${formatGBP(c.pay.labour)}`} />
            {c.pay.gas > 0 && <Row label={`Engineer · ${division.settings.pay.gas_share_pct}% of gas`} v={`− ${formatGBP(c.pay.gas)}`} />}
            {c.pay.materials > 0 && <Row label={`Engineer · materials reimbursed${c.pay.capped ? ' (capped)' : ''}`} v={`− ${formatGBP(c.pay.materials)}`} />}
          </> : <Row label="Engineer pay" v="- not submitted yet" />}
        </dl>
        <div className="mt-3 flex items-baseline justify-between border-t border-white/10 pt-3">
          <span className="text-sm font-bold text-white">Gross margin</span>
          <span className={`text-xl font-extrabold tabular ${c.revenue ? (c.margin >= 0 ? 'accent' : 'text-red-300') : 'text-white/30'}`}>
            {c.revenue ? formatGBP(c.margin) : '-'}{marginPct != null && <span className="ml-1 text-xs text-white/40">{marginPct}%</span>}
          </span>
        </div>
        {!c.revenue && <p className="mt-2 text-xs text-white/35">Shows once the engineer submits.</p>}
        {c.pay && <p className="mt-2 text-[11px] text-white/35">Materials: customer pays cost + {division.settings.materials_markup_pct}%, engineer gets cost back - the mark-up is the margin.</p>}
      </Card>

      {adding === 'time' && <TimeEntryModal job={job} onClose={() => setAdding(null)} />}
      {adding === 'material' && <MaterialModal job={job} onClose={() => setAdding(null)} />}
    </div>
  )
}

function Row({ label, v }) {
  return <div className="flex items-baseline justify-between"><dt className="text-white/55">{label}</dt><dd className="tabular text-white/85">{v}</dd></div>
}

function Receipts({ jobId }) {
  const s = useStore()
  const receipts = photosFor(s, jobId).filter((p) => p.step === 'receipts')
  return (
    <div className="border-t border-white/10 px-5 py-3">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">Receipts {receipts.length ? <span className="text-white/60">({receipts.length})</span> : ''}</p>
      {receipts.length ? (
        <div className="flex flex-wrap gap-2">
          {receipts.map((p) => <a key={p.id} href={p.data} target="_blank" rel="noreferrer"><img src={p.data} alt="Receipt" className="h-24 w-20 rounded-lg object-cover" /></a>)}
        </div>
      ) : <p className="text-xs text-white/35">None uploaded by the engineer.</p>}
    </div>
  )
}

function Invoices({ job, invoices, visits, division, xero, onRaise, onPaid }) {
  const s = useStore()
  const cardReceipts = photosFor(s, job.id).filter((p) => p.step === 'card_receipt')
  const canRaise = isInvoiceable(division.slug, job.status)
  const open = ['booked', 'on_site'].includes(job.status)
  const multi = visits.length > 1 || (open && visits.length > 0)
  if (!invoices.length && !canRaise) {
    return <Card><Empty>{job.invoice_each_day === false && open ? 'One invoice at the end of the job, as agreed with the customer - raised when the engineer marks it complete.' : 'Nothing invoiced yet - the engineer\'s job sheet raises it.'}</Empty></Card>
  }
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        {invoices.map((invoice) => {
          const { subtotal, vat, total } = invoiceTotals(invoice, division.vat_rate)
          const v = visits.find((x) => x.id === invoice.visit_id)
          const receipt = cardReceipts.find((p) => p.caption === invoice.number)
          return (
            <Card key={invoice.id}>
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
                <h3 className="text-sm font-bold text-white">
                  {invoice.number ?? 'Draft'}{' '}
                  {v && multi && <Pill>Day {v.day_no} · {fmtDay(v.date)}</Pill>}
                  {!v && multi && <Pill>Whole job</Pill>}{' '}
                  {invoice.status === 'draft' && <Pill>Draft from the report</Pill>}
                  {invoice.status === 'raised' && <Pill tone="amber">Raised · unpaid</Pill>}
                  {invoice.status === 'paid' && <Pill tone="green">Paid{invoice.paid_via ? ` · ${invoice.paid_via.replace('_', ' ')}` : ''}</Pill>}{' '}
                  {invoice.ghl_invoice_number && <Pill>GHL {invoice.ghl_invoice_number}{invoice.ghl_status === 'sent' ? ' · sent to the customer' : ''}</Pill>}
                </h3>
                <span className="flex items-center gap-3 text-xs text-white/40">
                  {invoice.raised_at ? fmtWhen(invoice.raised_at) : ''}
                  {invoice.status !== 'draft' && <Link to={`/doc/invoice/${job.id}/${invoice.id}`} className="accent font-semibold hover:underline">Open</Link>}
                  {invoice.status === 'raised' && <Button size="sm" onClick={() => onPaid(invoice)} title="Bank transfer or card machine received">Mark as paid</Button>}
                </span>
              </div>
              {invoice.notes && <p className="border-b border-white/5 px-5 py-2.5 text-xs text-white/55 whitespace-pre-line">{invoice.notes}</p>}
              {receipt && <a href={receipt.data} target="_blank" rel="noreferrer" className="flex items-center gap-3 border-b border-white/5 px-5 py-2.5 text-xs text-white/55 hover:text-white"><img src={receipt.data} alt="Card machine receipt" className="h-12 w-10 rounded object-cover" />Card machine receipt - tap to open</a>}
              {invoice.lines?.length ? (
                <table className="w-full text-sm">
                  <thead><tr className="text-[11px] font-semibold uppercase tracking-wider text-white/35">
                    <th className="px-5 py-2 text-left">Description</th><th className="px-2 py-2 text-right">Qty</th><th className="px-2 py-2 text-right">Rate</th><th className="px-5 py-2 text-right">Total</th>
                  </tr></thead>
                  <tbody>
                    {invoice.lines.map((l, i) => (
                      <tr key={i} className="border-t border-white/5">
                        <td className="px-5 py-3 text-white/80">{l.description}{l.tbc && <> <Pill tone="amber">{typeof l.tbc === 'string' ? l.tbc : 'rate TBC'}</Pill></>}</td>
                        <td className="px-2 py-3 text-right tabular text-white/60">{l.qty} {l.unit}</td>
                        <td className="px-2 py-3 text-right tabular text-white/60">{formatGBP(l.unit_price)}</td>
                        <td className="px-5 py-3 text-right font-semibold tabular text-white">{formatGBP(l.qty * l.unit_price)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-white/10">
                    <tr><td colSpan="3" className="px-5 py-1.5 text-right text-white/50">Subtotal</td><td className="px-5 py-1.5 text-right tabular text-white/80">{formatGBP(subtotal)}</td></tr>
                    <tr><td colSpan="3" className="px-5 py-1.5 text-right text-white/50">VAT {division.vat_rate}%</td><td className="px-5 py-1.5 text-right tabular text-white/80">{formatGBP(vat)}</td></tr>
                    <tr><td colSpan="3" className="px-5 pb-4 pt-2 text-right font-bold text-white">Total</td><td className="accent px-5 pb-4 pt-2 text-right text-lg font-extrabold tabular">{formatGBP(total)}</td></tr>
                  </tfoot>
                </table>
              ) : <Empty>No lines yet.</Empty>}
            </Card>
          )
        })}
        {open && visits.length > 0 && <p className="text-xs text-white/40">{job.invoice_each_day === false ? 'The job is continuing - one invoice at the end, as agreed with the customer.' : 'The job is continuing - each further day is invoiced when its job sheet is submitted.'}</p>}
      </div>

      <Card className="p-5">
        <h3 className="text-sm font-bold text-white">Raises into</h3>
        <p className="mb-3 text-xs text-white/45">This division's own books. Never the other division's.</p>
        <div className="rounded-xl border border-white/10 bg-white/5 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Xero</p>
          <p className="mt-1 text-sm font-semibold text-white">{division.legal_entity}</p>
          {xero?.connected ? <Pill tone="green">Connected</Pill> : <Pill tone="amber">Xero not connected yet</Pill>}
        </div>
        {canRaise && <Button className="mt-3 w-full" onClick={onRaise}>Raise invoice</Button>}
        {invoices.some((i) => i.auto) && <p className="mt-3 text-xs text-white/45">Raised the moment the engineer submitted a job sheet, from their hours, gas and materials (+{division.settings.materials_markup_pct}% on materials). The customer had the payment link within seconds.</p>}
        {invoices.some((i) => i.status === 'raised') && <p className="mt-2 text-[11px] text-white/40">Mark an invoice paid when a bank transfer lands or the card machine was used. The engineer's pay for that day releases; the report emails itself once the job is complete and every invoice is paid.</p>}
      </Card>
    </div>
  )
}

function Activity({ items }) {
  return (
    <Card className="p-5">
      {items.length ? (
        <ol className="space-y-4">
          {items.map((a) => (
            <li key={a.id} className="flex gap-3">
              <span className="accent-bg mt-1.5 h-2 w-2 shrink-0 rounded-full" />
              <div>
                <p className="text-sm text-white/85">{a.what}</p>
                <p className="text-[11px] text-white/35">{fmtWhen(a.at)} · {a.who}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : <Empty>Nothing yet.</Empty>}
    </Card>
  )
}

// "What the customer reported": GHL's Job Description at booking, editable
// here because the office often books first and gets the detail afterwards.
function Reported({ job, byId }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(job.reported || '')
  async function save() { await setReported(job.id, text.trim(), byId); setEditing(false) }
  return (
    <>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-bold text-white">What the customer reported</h3>
        {!editing && <button onClick={() => { setText(job.reported || ''); setEditing(true) }} className="accent text-xs font-semibold">{job.reported ? 'Edit' : 'Add'}</button>}
      </div>
      {editing ? (
        <div>
          <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-white/40" placeholder="What the customer told us - where the leak is, what they've noticed, access notes" />
          <div className="mt-2 flex gap-2"><Button size="sm" onClick={save}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button></div>
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-white/70 whitespace-pre-line">{job.reported || <span className="text-white/35">Nothing yet - the GHL contact's Job Description was empty when it was booked.</span>}</p>
      )}
    </>
  )
}


// Close a booking that will never get a job sheet. Picks a reason so the activity log says why.
function CloseJobModal({ job, onClose, onDone }) {
  const [reason, setReason] = useState('done_ghl')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-neutral-900 p-5 text-white" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-extrabold">Close {job.job_number}</h3>
        <p className="mt-1 text-xs text-white/50">{job.customer_name}. The job leaves the live board and the morning digest. Nothing is sent to the customer.</p>
        <div className="mt-3 space-y-1.5">
          {CLOSE_REASONS.map(([k, label]) => <label key={k} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm ${reason === k ? 'border-brand-yellow bg-white/5' : 'border-white/10'}`}><input type="radio" name="close" checked={reason === k} onChange={() => setReason(k)} className="accent-brand-yellow" />{label}</label>)}
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm outline-none focus:border-brand-yellow" />
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-xl border border-white/15 py-2.5 text-sm font-semibold">Cancel</button>
          <button disabled={busy} onClick={async () => { setBusy(true); await onDone(reason, note); setBusy(false) }} className="flex-1 rounded-xl bg-brand-yellow py-2.5 text-sm font-bold text-brand-black disabled:opacity-50">{busy ? 'Closing…' : 'Close job'}</button>
        </div>
      </div>
    </div>
  )
}
