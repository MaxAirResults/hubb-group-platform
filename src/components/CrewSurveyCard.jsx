import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Card, Button } from './ui'
import { fmtDay } from '../lib/dates'

// What the crew needs from the survey: where, what, why, the pictures and sketch,
// the plan agreed on the order form, and a way to ask the office for anything.
async function api(method, body, query = '') {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch(`/api/pc/crew${query}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: body ? JSON.stringify(body) : undefined })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'Something went wrong')
  return d
}
const KINDS = [['materials', 'Materials'], ['question', 'Question'], ['problem', 'Problem'], ['extra', 'Customer wants extra']]

export default function CrewSurveyCard({ job }) {
  const [s, setS] = useState(undefined)
  const [open, setOpen] = useState(null)
  const [ask, setAsk] = useState(false)
  const [kind, setKind] = useState('materials')
  const [text, setText] = useState('')
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { api('GET', null, `?jobId=${job.id}`).then((d) => setS(d.survey)).catch(() => setS(null)) }, [job.id])
  const send = async () => {
    setBusy(true)
    try { await api('POST', { jobId: job.id, kind, text }); setSent('Sent to the office. It is on their To do now.'); setText(''); setAsk(false) } catch (e) { setSent(e.message) } finally { setBusy(false) }
  }
  const sketches = (s?.photos || []).filter((p) => p.sketch), photos = (s?.photos || []).filter((p) => !p.sketch)
  return (
    <>
      <Card className="mb-3 p-4">
        <div className="flex items-baseline justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Ask the office</p>
          {sent && <span className="text-[11px] text-white/50">{sent}</span>}
        </div>
        {!ask ? (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {KINDS.map(([k, l]) => <Button key={k} variant="ghost" onClick={() => { setKind(k); setAsk(true); setSent('') }}>{l}</Button>)}
          </div>
        ) : (
          <div className="mt-2">
            <div className="flex flex-wrap gap-1.5">{KINDS.map(([k, l]) => <button key={k} onClick={() => setKind(k)} className={`rounded-full px-3 py-1 text-xs font-semibold ${kind === k ? 'accent-bg text-black' : 'bg-white/10 text-white/70'}`}>{l}</button>)}</div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder={kind === 'materials' ? 'What you need, how many, and by when' : 'What has come up'} className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-base text-white outline-none" />
            <div className="mt-2 flex gap-2"><Button variant="ghost" className="flex-1" onClick={() => setAsk(false)}>Cancel</Button><Button className="flex-1" disabled={busy || !text.trim()} onClick={send}>{busy ? 'Sending…' : 'Send to the office'}</Button></div>
          </div>
        )}
      </Card>
      {s && (
        <Card className="mb-3 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">From the survey{s.surveyor ? ` · ${s.surveyor.split(' ')[0]}` : ''}</p>
          {s.order && (
            <div className="mt-2 rounded-xl bg-white/5 p-3 text-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Plan agreed with the customer</p>
              <p className="mt-1 text-white/85">{s.order.start ? `Start ${fmtDay(s.order.start)}` : 'Start date to be confirmed'}{s.order.days ? ` · ${s.order.days} day${s.order.days === 1 ? '' : 's'}` : ''}{s.order.start_early ? ' · happy to start earlier' : ''}</p>
              {s.order.guarantee?.length > 0 && <p className="text-xs text-white/55">Guarantee: {s.order.guarantee.join(', ')}</p>}
              {s.order.works_address && <p className="text-xs text-white/55">Works at: {s.order.works_address}</p>}
              {s.order.notes && <p className="mt-1 text-xs text-white/70">{s.order.notes}</p>}
            </div>
          )}
          {(s.cause || s.findings || s.recommend) && (
            <div className="mt-3 space-y-1 text-sm">
              {s.cause && <p><span className="text-white/45">Cause: </span><span className="text-white/85">{s.cause}</span></p>}
              {s.findings && <p><span className="text-white/45">Findings: </span><span className="text-white/85">{s.findings}</span></p>}
              {s.recommend && <p><span className="text-white/45">Recommended: </span><span className="text-white/85">{s.recommend}</span></p>}
            </div>
          )}
          {s.rooms?.length > 0 && <ul className="mt-3 space-y-1 text-sm">{s.rooms.map((r, i) => <li key={i} className="flex justify-between gap-2 text-white/75"><span>{r.name}{r.notes ? <span className="text-white/45"> · {r.notes}</span> : ''}</span>{r.reading != null && <span className="tabular text-white/55">{r.reading}%</span>}</li>)}</ul>}
          {sketches.length > 0 && <><p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/35">Sketch</p><div className="mt-1 grid grid-cols-2 gap-2">{sketches.map((p, i) => <button key={i} onClick={() => setOpen(p.url)} className="overflow-hidden rounded-xl bg-white"><img src={p.thumb} alt="Sketch" className="h-32 w-full object-contain" /></button>)}</div></>}
          {photos.length > 0 && <><p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/35">Photos · {photos.length}</p><div className="mt-1 grid grid-cols-3 gap-1.5">{photos.map((p, i) => <button key={i} onClick={() => setOpen(p.url)} className="relative overflow-hidden rounded-lg"><img src={p.thumb} alt={p.room || ''} className="h-24 w-full object-cover" />{p.room && <span className="absolute bottom-0 left-0 right-0 truncate bg-black/60 px-1 py-0.5 text-[10px] text-white">{p.room}</span>}</button>)}</div></>}
          {!s.order && !s.cause && !photos.length && !sketches.length && <p className="mt-2 text-sm text-white/50">The survey has no notes or photos yet. Ask the office if you need more.</p>}
        </Card>
      )}
      {open && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3" onClick={() => setOpen(null)}><img src={open} alt="" className="max-h-full max-w-full rounded-lg object-contain" /></div>}
    </>
  )
}
