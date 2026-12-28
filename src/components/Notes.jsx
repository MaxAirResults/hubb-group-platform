import { useState } from 'react'
import { useStore, addNote, deleteNote } from '../data/store'
import { jobNotes, customerNotes, customerKey, personById } from '../data/queries'
import { useAuth } from '../context/AuthContext'
import { useDivision } from '../context/DivisionContext'
import { fmtWhen } from '../lib/dates'
import { Card, Button, Pill } from './ui'
import { TextArea } from './form'

// Notes on a job, and notes on the customer that follow them onto every job.
// Two kinds: office-only (engineers never see these - the database enforces
// it) and shared (office and the engineer on the job). Engineers write
// shared notes; the office chooses.
export default function Notes({ job, compact = false }) {
  const s = useStore()
  const { profile } = useAuth()
  const { isField } = useDivision()
  const [body, setBody] = useState('')
  const [scope, setScope] = useState('job')
  const [visibility, setVisibility] = useState(isField ? 'shared' : 'office')
  const visible = (n) => !isField || n.visibility === 'shared'
  const onJob = jobNotes(s, job.id).filter(visible)
  const onCustomer = customerNotes(s, job).filter(visible)

  const save = async () => {
    if (!body.trim()) return
    await addNote({ division_id: job.division_id, job_id: scope === 'job' ? job.id : null, customer_key: scope === 'customer' ? customerKey(job) : null,
      body: body.trim(), visibility: isField ? 'shared' : visibility }, profile.id)
    setBody('')
  }

  const Row = ({ n }) => (
    <li className="flex gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-line text-sm text-white/80">{n.body}</p>
        <p className="text-[11px] text-white/35">
          {personById(s, n.author_id)?.full_name || 'Someone'} · {fmtWhen(n.at)}
          {!isField && <> · <span className={n.visibility === 'shared' ? 'text-emerald-300/80' : 'text-white/45'}>{n.visibility === 'shared' ? 'shared with engineer' : 'office only'}</span></>}
        </p>
      </div>
      {(n.author_id === profile.id || !isField) && <button onClick={() => deleteNote(n.id)} className="self-start text-[11px] text-white/25 hover:text-red-300">remove</button>}
    </li>
  )

  return (
    <Card className={compact ? 'p-4' : 'p-5'}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-white">Notes</h3>
        <div className="flex gap-1 rounded-lg bg-white/5 p-0.5 text-[11px] font-semibold">
          {[['job', 'This job'], ['customer', 'This customer']].map(([k, l]) => (
            <button key={k} onClick={() => setScope(k)} className={`rounded-md px-2 py-1 ${scope === k ? 'accent-bg text-black' : 'text-white/50'}`}>{l}</button>
          ))}
        </div>
      </div>
      <TextArea rows={2} value={body} onChange={(e) => setBody(e.target.value)}
        placeholder={scope === 'job' ? (isField ? 'A note for the office about this job' : 'A note about this job') : `A note about ${job.customer_name} - shows on all their jobs`} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {isField ? (
          <span className="text-[11px] text-white/40">Your notes go to the office.</span>
        ) : (
          <div className="flex gap-1 rounded-lg bg-white/5 p-0.5 text-[11px] font-semibold">
            {[['office', 'Office only'], ['shared', 'Share with engineer']].map(([k, l]) => (
              <button key={k} onClick={() => setVisibility(k)} className={`rounded-md px-2 py-1 ${visibility === k ? (k === 'shared' ? 'bg-emerald-400 text-black' : 'bg-white/20 text-white') : 'text-white/50'}`}>{l}</button>
            ))}
          </div>
        )}
        <Button size="sm" disabled={!body.trim()} onClick={save}>Add note</Button>
      </div>

      {onCustomer.length > 0 && (
        <div className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-1">
          <p className="pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-200/80">About {job.customer_name}</p>
          <ul className="divide-y divide-white/5">{onCustomer.map((n) => <Row key={n.id} n={n} />)}</ul>
        </div>
      )}
      {onJob.length > 0 ? (
        <ul className="mt-2 divide-y divide-white/5">{onJob.map((n) => <Row key={n.id} n={n} />)}</ul>
      ) : onCustomer.length === 0 && <p className="mt-3 text-xs text-white/35">No notes yet.</p>}
      {!isField && onJob.some((n) => n.visibility === 'shared') === false && onJob.length > 0 && <p className="mt-1 text-[11px] text-white/30"><Pill>office only</Pill> notes never reach the engineer's phone.</p>}
    </Card>
  )
}
