import { useDraft, freshDraft, clearDraft } from '../../../lib/useDraft'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useStore, submitWorksDay } from '../../../data/store'
import { jobById, divisionById, openEntryFor, visitsFor, personById, crewFor, crewLabel } from '../../../data/queries'
import { useAuth } from '../../../context/AuthContext'
import { Field, TextInput, NumberInput, TextArea, Select, TimeInput } from '../../../components/form'
import { Card, Button, Empty } from '../../../components/ui'
import PhotoPicker from '../../../components/PhotoPicker'
import Dictate from '../../../components/Dictate'
import { nowHHMM, hoursBetween, fmtDay } from '../../../lib/dates'

// The crew's log for one day on a works job: hours, what got done, how far
// along the job is, photos, anything bought. No customer invoice comes off
// this - that is done in the survey app - so it is short.
export default function WorksDaySheet() {
  const { id } = useParams()
  const s = useStore()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const job = jobById(s, id)
  const division = divisionById(s, job?.division_id)
  const clock = openEntryFor(s, id, profile.id)
  const visits = visitsFor(s, id)
  const dayNo = visits.length + 1
  const last = visits[visits.length - 1]
  const draft = freshDraft(`works-day.${id}`)
  const [f, setF] = useState(() => draft || ({
    arrived_at: clock?.start || '08:00', left_at: nowHHMM(),
    hours: clock ? Math.max(0.5, hoursBetween(clock.start, nowHHMM())) : '',
    summary: '', percent: String(job?.percent_complete || last?.percent_complete || 0), complete: false,
    helper_id: job?.helper_id || '', materials: [], photos: [], office_notes: '',
  }))
  useDraft(`works-day.${id}`, f)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!job) return <div className="p-6"><Card><Empty>Job not found. <Link to="/field" className="accent">Back</Link></Empty></Card></div>
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? v.target.value : v }))
  const setTime = (k) => (e) => setF((x) => { const n = { ...x, [k]: e.target.value }; const h = hoursBetween(n.arrived_at, n.left_at); return h > 0 ? { ...n, hours: h } : n })
  const setMat = (i, k, v) => setF((x) => ({ ...x, materials: x.materials.map((m, j) => (j === i ? { ...m, [k]: v } : m)) }))
  const crew = crewFor(s, job.division_id).filter((m) => m.profile_id !== profile.id)
  const helperFirst = personById(s, f.helper_id)?.full_name?.split(' ')[0]
  const ok = Number(f.hours) > 0 && f.summary.trim()
  const back = `/field/job/${job.id}`
  const submit = async () => {
    setBusy(true); setError('')
    try { await submitWorksDay(job.id, f, profile.id); clearDraft(`works-day.${id}`); navigate(back) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="flex min-h-full flex-col bg-neutral-950">
      <header className="sticky top-0 z-10 border-b border-white/10 bg-black px-4 pb-3" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}>
        <div className="flex items-center justify-between gap-3">
          <button onClick={() => navigate(back)} className="text-sm text-white/50">✕ Close</button>
          <div className="min-w-0 text-center">
            <p className="truncate text-sm font-bold text-white">Day {dayNo}{job.works_days > 1 ? ` of ${job.works_days}` : ''} - log it</p>
            <p className="truncate text-[11px] text-white/40">{job.customer_name} · {job.postcode}</p>
          </div>
          <span className="w-12" />
        </div>
      </header>
      <div className="flex-1 overflow-y-auto px-4 py-5 pb-36">
        {visits.length > 0 && (
          <Card className="mb-5 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">So far</p>
            <ul className="mt-1.5 space-y-1 text-sm">{visits.map((v) => <li key={v.id} className="flex justify-between text-white/60"><span>Day {v.day_no} · {fmtDay(v.date)}</span><span className="tabular">{v.hours} hr · {v.percent_complete ?? 0}%</span></li>)}</ul>
          </Card>
        )}
        <div className="grid grid-cols-2 gap-3 *:min-w-0 *:overflow-hidden">
          <Field label="Arrived"><TimeInput value={f.arrived_at} onChange={setTime('arrived_at')} /></Field>
          <Field label="Left"><TimeInput value={f.left_at} onChange={setTime('left_at')} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3 *:min-w-0">
          <Field label="Hours on site"><NumberInput step="0.5" min="0" value={f.hours} onChange={set('hours')} /></Field>
          <Field label="With you today"><Select value={f.helper_id} onChange={(e) => set('helper_id')(e.target.value === 'none' ? '' : e.target.value)} placeholder="Nobody else" options={[{ value: 'none', label: 'Nobody else' }, ...crew.map((m) => ({ value: m.profile_id, label: crewLabel(m) }))]} /></Field>
        </div>
        <Field label="What got done today">
          <Dictate value={f.summary} onChange={set('summary')} rows={3} placeholder="e.g. Hacked off the plaster to 1.2m in the lounge and hallway, membrane fitted, first coat on the hallway." />
        </Field>
        <Field label={`How far along is the whole job - ${f.complete ? 100 : f.percent}%`}>
          <input type="range" min="0" max="100" step="5" value={f.complete ? 100 : f.percent} onChange={set('percent')} disabled={f.complete} className="w-full accent-[#f5c518]" />
          <label className="mt-2 flex items-center gap-2 text-sm text-white/75"><input type="checkbox" checked={f.complete} onChange={(e) => setF((x) => ({ ...x, complete: e.target.checked }))} className="h-4 w-4 accent-[#f5c518]" /> Job finished - this was the last day</label>
        </Field>
        <Field label="Photos of today's work"><PhotoPicker step="works" photos={f.photos} onChange={set('photos')} max={20} /></Field>
        <Field label="Anything you bought today" hint="You get it back in full">
          <div className="space-y-2">
            {f.materials.map((m, i) => (
              <div key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <TextInput value={m.description} onChange={(e) => setMat(i, 'description', e.target.value)} placeholder="What it was" />
                <div className="mt-2 grid grid-cols-[1fr_72px_96px_auto] items-center gap-2 *:min-w-0">
                  <TextInput value={m.supplier} onChange={(e) => setMat(i, 'supplier', e.target.value)} placeholder="Supplier" />
                  <NumberInput min="1" value={m.qty} onChange={(e) => setMat(i, 'qty', e.target.value)} placeholder="Qty" />
                  <NumberInput min="0" step="0.01" value={m.unit_cost} onChange={(e) => setMat(i, 'unit_cost', e.target.value)} placeholder="£ each" />
                  <button type="button" onClick={() => setF((x) => ({ ...x, materials: x.materials.filter((_, j) => j !== i) }))} className="px-1 text-white/30" aria-label="Remove">✕</button>
                </div>
                {f.helper_id && <div className="mt-2 flex items-center gap-1 text-[11px] text-white/45">Paid by {[['me', 'Me'], ['helper', helperFirst]].map(([v, l]) => <button key={v} type="button" onClick={() => setMat(i, 'paid_by', v)} className={`rounded-full px-2.5 py-0.5 font-semibold ${(m.paid_by || 'me') === v ? 'accent-bg text-black' : 'bg-white/10 text-white/60'}`}>{l}</button>)}</div>}
              </div>
            ))}
            <Button type="button" variant="ghost" className="w-full" onClick={() => setF((x) => ({ ...x, materials: [...x.materials, { description: '', supplier: '', qty: 1, unit_cost: '', paid_by: 'me' }] }))}>+ Add something you bought</Button>
          </div>
        </Field>
        <Field label="Anything for the office" hint="Problems, extras the customer asked for, materials you need tomorrow"><TextArea rows={2} value={f.office_notes} onChange={set('office_notes')} /></Field>
        {error && <p className="mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{error}</p>}
      </div>
      <div className="fixed inset-x-0 bottom-0 flex gap-3 border-t border-white/10 bg-black px-4 py-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <Button variant="ghost" className="flex-1" onClick={() => navigate(back)}>Cancel</Button>
        <Button className="flex-[2]" disabled={!ok || busy} onClick={submit}>{busy ? 'Saving…' : f.complete ? 'Submit - job finished' : `Submit day ${dayNo}`}</Button>
      </div>
    </div>
  )
}
