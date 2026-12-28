import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore, setStage, syncFromSurveyApp } from '../../data/store'
import { jobsIn, personById, invoicesFor, invoiceTotals, isContinuing, visitsFor } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { useAuth } from '../../context/AuthContext'
import { boardStages, nextStage, isWorks } from '../../lib/status'
import { fmtDay } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { PageHeader, Card, Empty, Button } from '../../components/ui'
import Priority from '../../components/Priority'
import DispatchModal from '../../components/DispatchModal'
import { ArrowRightIcon } from '../../components/icons'

// The division's own pipeline as columns. Same board for every division; only
// the stages differ. The arrow on a card moves it one column along.
export default function Board() {
  const s = useStore()
  const { profile } = useAuth()
  const { division, isAll } = useDivision()

  if (isAll) {
    return (
      <>
        <PageHeader title="Job board" subtitle="Boards are per division - each one has its own stages" />
        <Card><Empty>Pick a division in the sidebar to see its board.</Empty></Card>
      </>
    )
  }

  const jobs = jobsIn(s, division.id)
  const stages = boardStages(division.slug)
  const [dispatching, setDispatching] = useState(null)
  const [syncing, setSyncing] = useState(false)

  return (
    <>
      <PageHeader title="Job board" subtitle={`${division.name} - ${jobs.length} jobs`}
        actions={isWorks(division.slug) && <Button size="sm" variant="subtle" disabled={syncing} onClick={async () => { setSyncing(true); try { const r = await syncFromSurveyApp(); window.alert(`${r.created?.length || 0} new from the survey app${r.wrote_back?.length ? `, ${r.wrote_back.length} stage${r.wrote_back.length === 1 ? '' : 's'} written back` : ''}`) } catch (e) { window.alert(e.message) } finally { setSyncing(false) } }}>{syncing ? 'Syncing…' : 'Sync from survey app'}</Button>} />
      <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex gap-3" style={{ minWidth: stages.length * 236 }}>
          {stages.map((st) => {
            // booked: the ones with nobody on them first, then by date
            const col = jobs.filter((j) => j.status === st.key).sort((a, b) => st.key === 'booked' ? (Number(Boolean(a.assigned_to)) - Number(Boolean(b.assigned_to))) || `${a.scheduled_date || '9'} ${a.scheduled_time || ''}`.localeCompare(`${b.scheduled_date || '9'} ${b.scheduled_time || ''}`) : 0)
            const unassigned = st.key === 'booked' ? col.filter((j) => !j.assigned_to).length : 0
            const next = nextStage(division.slug, st.key)
            return (
              <div key={st.key} className="w-56 shrink-0">
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-white/60">{st.label}</span>
                  <span className="text-xs tabular text-white/35">{unassigned > 0 && <span className="mr-2 rounded-full bg-amber-300/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">{unassigned} unassigned</span>}{col.length}</span>
                </div>
                <div className="min-h-24 space-y-2 rounded-2xl border border-white/10 bg-white/[0.02] p-2">
                  {col.length ? col.map((j) => {
                    const who = personById(s, j.assigned_to)
                    const total = invoicesFor(s, j.id).filter((i) => i.status !== 'draft').reduce((t, i) => t + invoiceTotals(i, division.vat_rate).total, 0)
                    return (
                      <div key={j.id} className={`group rounded-xl border bg-neutral-900 p-3 transition hover:border-white/25 ${!j.assigned_to && j.status === 'booked' ? 'border-amber-300/50 border-l-4' : 'border-white/10'}`}>
                        <Link to={`/office/job/${j.id}`} className="block">
                          <p className="flex items-center gap-2 truncate text-sm font-bold text-white">{j.customer_name} <Priority value={j.priority} /></p>
                          <p className="mt-0.5 truncate text-[11px] text-white/40">{j.postcode} · {j.job_number}{isContinuing(s, j) ? ` · day ${visitsFor(s, j.id).length + 1}` : ''}</p>
                          <p className="mt-2 text-[11px] text-white/50">
                            {who ? who.full_name : <span className="font-bold text-amber-300">Unassigned</span>}{j.scheduled_date ? ` · ${fmtDay(j.scheduled_date)} ${j.scheduled_time || ''}` : ''}
                          </p>
                        </Link>
                        <div className="mt-2 flex items-center justify-between">
                          {!who && j.status === 'booked'
                            ? <button onClick={() => setDispatching(j)} className="rounded-md bg-amber-300/15 px-2 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-300/25">Assign</button>
                            : <span className="accent text-[11px] font-bold tabular">{total ? formatGBP(total) : ''}</span>}
                          {next && (
                            <button onClick={() => setStage(j.id, next.key, profile.id, `Moved to ${next.label}`)}
                              title={`Move to ${next.label}`}
                              className="rounded-md p-1 text-white/30 opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100">
                              <ArrowRightIcon width="14" height="14" />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  }) : <p className="py-6 text-center text-[11px] text-white/25">-</p>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <DispatchModal job={dispatching} open={Boolean(dispatching)} onClose={() => setDispatching(null)} />
    </>
  )
}
