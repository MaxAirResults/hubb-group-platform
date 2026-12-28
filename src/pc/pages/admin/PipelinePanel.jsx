import { useState } from 'react'
import { PIPELINE, pipelineStage, PIPELINE_COLOR } from '../../lib/pipeline'
import { setJobStage } from '../../lib/setStage'

// The one place the office sets where a job is at. A single dropdown covering the
// whole survey-first journey — pick the stage, it saves, the board reflects it.
export default function PipelinePanel({ job, onUpdate }) {
  const [busy, setBusy] = useState(false)
  const stage = pipelineStage(job)
  const activeIdx = PIPELINE.findIndex((s) => s.key === stage)

  async function setStage(key) {
    if (key === stage) return
    setBusy(true)
    let note
    if (key === 'lost') {
      note = window.prompt('Reason it was declined / lost (optional):', job.pipeline_note || '')
      if (note === null) { setBusy(false); return }
    }
    await setJobStage(job, key, note)
    setBusy(false)
    onUpdate?.()
  }

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-white/50">Stage</h2>
        <span
          className="rounded-full px-3 py-1 text-xs font-bold text-brand-black"
          style={{ backgroundColor: PIPELINE_COLOR[stage] }}
        >
          {PIPELINE.find((s) => s.key === stage)?.label}
        </span>
      </div>

      {/* The single control — set where the job is at */}
      <select
        value={stage}
        disabled={busy}
        onChange={(e) => setStage(e.target.value)}
        className="w-full rounded-xl border border-white/15 bg-neutral-900 px-4 py-3 text-base font-semibold text-brand-white outline-none focus:border-brand-yellow disabled:opacity-50"
      >
        {PIPELINE.map((s) => (
          <option key={s.key} value={s.key}>{s.label}</option>
        ))}
      </select>

      {/* Progress rail (excludes the Lost stage) */}
      <div className="mt-4 flex gap-1">
        {PIPELINE.filter((s) => s.key !== 'lost').map((s, i) => (
          <div
            key={s.key}
            title={s.label}
            className="h-1.5 flex-1 rounded-full"
            style={{ backgroundColor: stage !== 'lost' && i <= activeIdx ? s.color : 'rgba(255,255,255,0.12)' }}
          />
        ))}
      </div>

      {job.works_booked_date && (
        <p className="mt-3 text-xs text-white/50">Works booked for {job.works_booked_date}</p>
      )}
      {job.payment_received_at && stage === 'paid' && (
        <p className="mt-1 text-xs text-status-approved">Works paid — surveyor commission earned ✓</p>
      )}
      {job.pipeline_note && stage === 'lost' && (
        <p className="mt-1 text-xs text-status-declined">Reason: {job.pipeline_note}</p>
      )}
    </div>
  )
}
