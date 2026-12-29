import { isWorks } from '../../lib/status'
import { useState, useEffect } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useStore, simulateGhlBooking } from '../../data/store'
import { jobsIn, divisionById, invoicesIn, invoiceTotals, notificationsFor, recentActivity, runSheet, jobOnDay } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { useAuth } from '../../context/AuthContext'
import { isOpen, isInvoiceable } from '../../lib/status'
import { todayISO, fmtWhen, addDays } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Stat, Button, Empty } from '../../components/ui'
import JobRow from '../../components/JobRow'
import DispatchModal from '../../components/DispatchModal'
import { PlusIcon, BoltIcon } from '../../components/icons'

export default function Dashboard() {
  const s = useStore()
  const { division, isAll, divisionId } = useDivision()
  const { isLive, profile } = useAuth()
  const scope = isAll ? null : divisionId
  const jobs = jobsIn(s, scope)
  const [dispatching, setDispatching] = useState(null)

  const slugOf = (j) => divisionById(s, j.division_id)?.slug
  const open = jobs.filter((j) => isOpen(slugOf(j), j.status))
  const today = jobs.filter((j) => jobOnDay(j, todayISO()) && isOpen(slugOf(j), j.status))
    .sort((a, b) => (a.scheduled_time || '').localeCompare(b.scheduled_time || ''))
  const needsEngineer = jobs.filter((j) => j.status === 'booked' && !j.assigned_to)
  const toInvoice = jobs.filter((j) => isInvoiceable(slugOf(j), j.status))
  const raised = invoicesIn(s, scope).filter((i) => i.status === 'raised')
  const awaitingPayment = jobs.filter((j) => raised.some((i) => i.job_id === j.id))
  const outstanding = raised.reduce((t, i) => t + invoiceTotals(i).total, 0)
  const attention = notificationsFor(s, profile, scope, false)
  const recent = recentActivity(s, scope).slice(0, 12)

  if (!isAll && isWorks(division?.slug)) return <Navigate to="/office/surveys" replace />
  return (
    <>
      <PageHeader
        title={isAll ? 'Group dashboard' : `${division.name}`}
        subtitle={isAll ? 'Every division at once' : division.legal_entity}
        actions={!isAll && (
          <>
            {!isLive && (
              <Button variant="ghost" onClick={() => simulateGhlBooking(division.id)} title="Demo: what the GHL webhook will deliver">
                <BoltIcon width="16" height="16" />
      {!isAll && isWorks(division?.slug) && <SurveysSnapshot />} Simulate a GHL booking
              </Button>
            )}
            <Link to="/office/jobs/new" className="accent-bg inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-black hover:brightness-110">
              <PlusIcon width="16" height="16" /> Manual job
            </Link>
          </>
        )}
      />

      {scope && <RunSheetCard divisionId={scope} />}

      <div className="mb-6 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <Head title="Needs your attention" count={attention.length} />
          {attention.length ? attention.map((n) => (
            <div key={n.id} className="flex items-center gap-3 border-b border-white/5 px-4 py-3 last:border-0">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE[n.tone]}`} />
              <Link to={n.to} className="min-w-0 flex-1 hover:underline">
                <span className="block truncate text-sm font-semibold text-white">{n.text}</span>
                <span className="block truncate text-xs text-white/45">{n.sub}</span>
              </Link>
              {n.kind === 'return' && <Button size="sm" onClick={() => setDispatching(jobs.find((j) => j.id === n.job_id))}>Book the return</Button>}
              {n.kind === 'assign' && <Button size="sm" onClick={() => setDispatching(jobs.find((j) => j.id === n.job_id))}>Assign</Button>}
              {n.kind === 'overdue_invoice' && <Link to="/office/invoices" className="accent text-xs font-semibold">Remind →</Link>}
              {n.kind === 'overdue_sheet' && <Link to={n.to} className="accent text-xs font-semibold">Open →</Link>}
            </div>
          )) : <Empty>Nothing needs you right now.</Empty>}
        </Card>
        <Card className="xl:col-span-2">
          <Head title="Recently" />
          {recent.length ? recent.map((a) => (
            <Link key={a.id} to={`/office/job/${a.job_id}`} className="flex gap-3 border-b border-white/5 px-4 py-2.5 last:border-0 hover:bg-white/5">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE[a.tone]}`} />
              <span className="min-w-0">
                <span className="block truncate text-sm text-white">{a.job.customer_name} <span className="text-white/40">· {a.job.job_number}</span></span>
                <span className="block text-xs text-white/50">{a.what}</span>
                <span className="block text-[11px] text-white/30">{fmtWhen(a.at)} · {a.who}</span>
              </span>
            </Link>
          )) : <Empty>Nothing in the last day or so.</Empty>}
        </Card>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Open jobs" value={open.length} accent />
        <Stat label="On today" value={today.length} hint={today.length ? 'See the schedule' : 'Nothing booked'} />
        <Stat label="Needs an engineer" value={needsEngineer.length} hint={needsEngineer.length ? 'Booked in GHL, nobody assigned' : 'Everyone assigned'} />
        <Stat label="Invoiced, unpaid" value={formatGBP(outstanding)} />
      </div>

      {isAll && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {s.divisions.filter((d) => d.active).map((d) => {
            const mine = jobs.filter((j) => j.division_id === d.id)
            const mineOpen = mine.filter((j) => isOpen(d.slug, j.status))
            return (
              <Card key={d.id} className="p-4" style={{ borderLeft: `3px solid ${d.accent}` }}>
                <p className="text-sm font-bold text-white">{d.name}</p>
                <p className="text-[11px] text-white/40">{d.legal_entity}</p>
                <div className="mt-3 flex gap-6">
                  <div><p className="text-xl font-extrabold tabular" style={{ color: d.accent }}>{mineOpen.length}</p><p className="text-[11px] text-white/40">open</p></div>
                  <div><p className="text-xl font-extrabold tabular text-white">{mineOpen.filter((j) => j.scheduled_date === todayISO()).length}</p><p className="text-[11px] text-white/40">today</p></div>
                  <div><p className="text-xl font-extrabold tabular text-white">{mine.filter((j) => j.status === 'booked' && !j.assigned_to).length}</p><p className="text-[11px] text-white/40">unassigned</p></div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="space-y-6 xl:col-span-3">
          <Card>
            <Head title="Needs an engineer" count={needsEngineer.length} />
            {needsEngineer.length ? needsEngineer.map((j) => (
              <JobRow key={j.id} job={j} showDivision={isAll}
                trailing={<Button size="sm" onClick={() => setDispatching(j)}>Assign</Button>} />
            )) : <Empty>Every booking has an engineer.</Empty>}
          </Card>

          <Card>
            <Head title="On today" count={today.length} link="/office/schedule" linkLabel="Schedule" />
            {today.length ? today.map((j) => <JobRow key={j.id} job={j} showDivision={isAll} />)
              : <Empty>Nothing booked for today.</Empty>}
          </Card>
        </div>

        <div className="space-y-6 xl:col-span-2">
          <Card>
            <Head title="Awaiting payment" count={awaitingPayment.length} />
            {awaitingPayment.length ? awaitingPayment.map((j) => <JobRow key={j.id} job={j} showDivision={isAll} compact />)
              : <Empty>Nothing outstanding.</Empty>}
            <p className="px-4 pb-3 text-[11px] text-white/35">Invoiced by the system when the engineer submitted a job sheet - one per day on a multi-day job. Report goes out once the job is done and paid.</p>
          </Card>
          {(isAll || division?.settings.billing === 'quote') && (
            <Card>
              <Head title="Ready to invoice" count={toInvoice.length} />
              {toInvoice.length ? toInvoice.map((j) => <JobRow key={j.id} job={j} showDivision={isAll} compact />)
                : <Empty>Nothing waiting.</Empty>}
            </Card>
          )}

          <Card className="p-4">
            <p className="mb-2 text-sm font-bold text-white">Recent activity</p>
            <ul className="space-y-2">
              {s.activity.filter((a) => !scope || a.division_id === scope)
                .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6).map((a) => {
                  const j = s.jobs.find((x) => x.id === a.job_id)
                  return (
                    <li key={a.id} className="text-xs text-white/60">
                      <span className="text-white/85">{a.what}</span>
                      {j && <> · <Link to={`/office/job/${j.id}`} className="accent">{j.customer_name}</Link></>}
                    </li>
                  )
                })}
            </ul>
          </Card>
        </div>
      </div>

      {dispatching && <DispatchModal key={dispatching.id} job={dispatching} open onClose={() => setDispatching(null)} />}
    </>
  )
}

const TONE = { accent: 'accent-bg', amber: 'bg-amber-400', red: 'bg-red-400', green: 'bg-emerald-400' }

// Tomorrow's (or today's) run as the office posts it in the engineers'
// WhatsApp group: a line per engineer, postcodes and times. One tap to copy.
function RunSheetCard({ divisionId }) {
  const s = useStore()
  const [which, setWhich] = useState(new Date().getHours() >= 14 ? 'tomorrow' : 'today')
  const [copied, setCopied] = useState(false)
  const date = which === 'today' ? todayISO() : addDays(todayISO(), 1)
  const sheet = runSheet(s, divisionId, date)
  const copy = async () => {
    try { await navigator.clipboard.writeText(sheet.text); setCopied(true); setTimeout(() => setCopied(false), 1800) }
    catch { window.prompt('Copy this:', sheet.text) }
  }
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <h2 className="text-sm font-bold text-white">Run sheet <span className="ml-1 font-normal text-white/40">for the WhatsApp group</span></h2>
        <div className="flex items-center gap-2">
          {[['today', 'Today'], ['tomorrow', 'Tomorrow']].map(([k, l]) => (
            <button key={k} onClick={() => setWhich(k)} className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${which === k ? 'accent-bg border-transparent text-black' : 'border-white/15 text-white/60 hover:bg-white/5'}`}>{l}</button>
          ))}
          <Button size="sm" onClick={copy} disabled={!sheet.jobs.length}>{copied ? 'Copied' : 'Copy'}</Button>
        </div>
      </div>
      {sheet.jobs.length ? (
        <pre className="whitespace-pre-wrap px-4 py-3 font-sans text-sm leading-relaxed text-white/85">{sheet.text}</pre>
      ) : <Empty>Nothing booked {which}.</Empty>}
      {sheet.unassigned.length > 0 && <p className="border-t border-white/5 px-4 py-2 text-xs text-amber-200/80">{sheet.unassigned.length} job{sheet.unassigned.length === 1 ? '' : 's'} still unassigned - assign before you post it.</p>}
    </Card>
  )
}

function Head({ title, count, link, linkLabel }) {
  return (
    <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
      <h2 className="text-sm font-bold text-white">
        {title} {count > 0 && <span className="ml-1 text-white/40">{count}</span>}
      </h2>
      {link && <Link to={link} className="accent text-xs font-semibold">{linkLabel} →</Link>}
    </div>
  )
}


// Property Care: the surveys half of the business at a glance, next to the works.
function SurveysSnapshot() {
  const [n, setN] = useState(null)
  useEffect(() => {
    let on = true
    ;(async () => {
      const { supabase } = await import('../../lib/supabase')
      if (!supabase) return
      const today = new Date().toISOString().slice(0, 10)
      const week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
      const [{ count: booked }, { count: pending }, { count: sent }, { count: free }] = await Promise.all([
        supabase.from('survey_jobs').select('id', { count: 'exact', head: true }).eq('status', 'booked').gte('survey_date', today).lte('survey_date', week),
        supabase.from('survey_jobs').select('id', { count: 'exact', head: true }).eq('status', 'quote_pending_approval'),
        supabase.from('survey_jobs').select('id', { count: 'exact', head: true }).eq('status', 'quote_sent'),
        supabase.from('survey_jobs').select('id', { count: 'exact', head: true }).eq('survey_type', 'free').gte('survey_date', today),
      ])
      if (on) setN({ booked: booked || 0, pending: pending || 0, sent: sent || 0, free: free || 0 })
    })()
    return () => { on = false }
  }, [])
  const Tile = ({ to, label, value }) => (
    <Link to={to} className="rounded-xl border border-white/10 bg-white/5 p-4 hover:bg-white/10">
      <p className="text-2xl font-extrabold text-white">{value ?? '–'}</p>
      <p className="text-xs font-semibold text-white/50">{label}</p>
    </Link>
  )
  return (
    <section className="mb-6">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wider text-white/40">Surveys</h2>
        <Link to="/office/surveys" className="text-xs font-semibold accent">Open surveys →</Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile to="/office/surveys/jobs" label="Surveys booked, next 7 days" value={n?.booked} />
        <Tile to="/office/surveys/pending" label="Quotes to approve" value={n?.pending} />
        <Tile to="/office/surveys/sent" label="Quotes with customers" value={n?.sent} />
        <Tile to="/office/surveys/jobs" label="Free surveys coming up" value={n?.free} />
      </div>
    </section>
  )
}
