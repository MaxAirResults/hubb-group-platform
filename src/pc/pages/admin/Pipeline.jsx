import { useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext, useNavigate } from 'react-router-dom'
import { usePcScope, inScope } from '../../context/scope'
import { PIPELINE, pipelineStage } from '../../lib/pipeline'
import { setJobStage } from '../../lib/setStage'
import { formatGBP } from '../../lib/money'

// CRM board — every customer grouped by stage. Drag a card between columns to
// move that customer through the pipeline (desktop drag-and-drop).
const WORKS_STAGES = ['works_booked', 'works_in_progress', 'works_complete', 'paid']
const FREE_HIDE = ['survey_paid', 'report_sent', 'quote_requested']

export default function Pipeline() {
  const ctx = useOutletContext()
  const scope = usePcScope()
  // Inside a survey section: only that section's jobs, and works stages fold into one "Won" column -
  // the works board owns those stages and mirrors them back here.
  const jobs = useMemo(() => (ctx.jobs || []).filter((j) => inScope(j, scope)), [ctx.jobs, scope])
  const { quotesByJob = {}, reload } = ctx
  const stages = useMemo(() => {
    if (!scope) return PIPELINE
    return PIPELINE.filter((s) => !WORKS_STAGES.includes(s.key) && (scope !== 'free' || !FREE_HIDE.includes(s.key)))
      .map((s) => (s.key === 'accepted' ? { ...s, label: 'Won - in works' } : s))
  }, [scope])
  const fold = (st) => (scope && WORKS_STAGES.includes(st) ? 'accepted' : st)
  const navigate = useNavigate()

  // Local copy so a drop reflects instantly; re-syncs when the shared data reloads.
  const [localJobs, setLocalJobs] = useState(jobs)
  useEffect(() => { setLocalJobs(jobs) }, [jobs])

  const [dragId, setDragId] = useState(null)
  const [overCol, setOverCol] = useState(null)

  // Auto-scroll the board horizontally when a card is dragged near an edge —
  // native drag-and-drop won't scroll the container on its own.
  const scrollRef = useRef(null)
  const pointerX = useRef(null)
  const rafRef = useRef(null)
  function startAutoScroll() {
    if (rafRef.current) return
    const step = () => {
      const el = scrollRef.current
      if (el && pointerX.current != null) {
        const r = el.getBoundingClientRect()
        const EDGE = 100
        const SPEED = 20
        if (pointerX.current > r.right - EDGE) el.scrollLeft += SPEED
        else if (pointerX.current < r.left + EDGE) el.scrollLeft -= SPEED
      }
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
  }
  function stopAutoScroll() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    pointerX.current = null
  }
  useEffect(() => stopAutoScroll, [])

  const byStage = useMemo(() => {
    const g = Object.fromEntries(stages.map((s) => [s.key, []]))
    for (const j of localJobs) {
      const st = fold(pipelineStage(j))
      ;(g[st] || (g[st] = [])).push(j)
    }
    return g
  }, [localJobs, stages, scope])

  async function drop(targetKey) {
    const id = dragId
    setDragId(null)
    setOverCol(null)
    stopAutoScroll()
    if (!id) return
    const job = localJobs.find((j) => j.id === id)
    if (!job || pipelineStage(job) === targetKey) return
    let note
    if (targetKey === 'lost') {
      note = window.prompt('Reason it was declined / lost (optional):', job.pipeline_note || '')
      if (note === null) return // cancelled the drop
    }
    const { patch, ok } = await setJobStage(job, targetKey, note)
    setLocalJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)))
    if (!ok) {
      setLocalJobs(jobs) // roll back
      return
    }
    reload?.()
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">Pipeline</h1>
        <p className="text-sm text-white/50">Drag a customer between columns to move their stage. Tap a card to open the job.</p>
      </div>

      <div
        ref={scrollRef}
        onDragOver={(e) => { e.preventDefault(); pointerX.current = e.clientX }}
        className="flex gap-4 overflow-x-auto pb-4"
      >
        {stages.map((s) => {
          const list = byStage[s.key] || []
          const isOver = overCol === s.key
          return (
            <div
              key={s.key}
              onDragOver={(e) => { e.preventDefault(); setOverCol(s.key) }}
              onDragLeave={(e) => { if (e.currentTarget === e.target) setOverCol(null) }}
              onDrop={(e) => { e.preventDefault(); drop(s.key) }}
              className={`w-72 shrink-0 rounded-xl p-1 transition ${isOver ? 'bg-brand-yellow/10 ring-2 ring-brand-yellow/50' : ''}`}
            >
              <div className="mb-2 flex items-center gap-2 px-1">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                <h2 className="text-sm font-bold text-brand-white">{s.label}</h2>
                <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold text-white/60">{list.length}</span>
              </div>
              <div className="min-h-16 space-y-2">
                {list.length === 0 && (
                  <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-xs text-white/30">
                    {isOver ? 'Drop here' : 'None'}
                  </p>
                )}
                {list.map((j) => {
                  const q = quotesByJob[j.id]
                  return (
                    <div
                      key={j.id}
                      draggable
                      onDragStart={(e) => { setDragId(j.id); e.dataTransfer.effectAllowed = 'move'; startAutoScroll() }}
                      onDragEnd={() => { setDragId(null); setOverCol(null); stopAutoScroll() }}
                      onClick={() => navigate(`/office/surveys/job/${j.id}`)}
                      className={`cursor-grab rounded-xl border border-white/10 bg-white/5 p-3 text-left hover:border-white/20 hover:bg-white/[0.07] active:cursor-grabbing ${dragId === j.id ? 'opacity-40' : ''}`}
                    >
                      <p className="truncate text-sm font-bold text-brand-white">{j.customer_name}</p>
                      <p className="truncate text-xs text-white/50">{j.property_address}</p>
                      <div className="mt-1 flex items-center justify-between text-xs">
                        <span className="text-white/40">{j.job_number}</span>
                        {q?.total_inc_vat ? <span className="font-semibold text-brand-yellow">{formatGBP(q.total_inc_vat)}</span> : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
