import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { BUCKETS, LOST_REASONS, CHANNELS, bucketOf, quotedAt, daysSince, addDays, niceDay, today } from '../lib/close'
import { gbp } from '../lib/pricelist'

async function callClose(body) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/pc/close', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'Failed')
  return d
}

// Quotes to close. Shared by the office (team view, filter by surveyor) and the
// surveyor's phone (own jobs). `jobs` are open quoted jobs; `quotesByJob` the best quote per job.
export default function CloseBoard({ jobs, quotesByJob, profilesById = {}, me, team = false, onChanged, jobLink }) {
  const [sheet, setSheet] = useState(null) // { job, mode: 'touch'|'lost'|'park' }
  const [who, setWho] = useState('all')
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const surveyors = useMemo(() => { const ids = [...new Set(jobs.map((j) => j.assigned_surveyor_id).filter(Boolean))]; return ids.map((id) => ({ id, name: profilesById[id]?.full_name || 'Unassigned' })) }, [jobs, profilesById])
  const shown = who === 'all' ? jobs : jobs.filter((j) => j.assigned_surveyor_id === who)
  const grouped = useMemo(() => { const g = Object.fromEntries(BUCKETS.map((b) => [b.key, []])); for (const j of shown) g[bucketOf(j, quotesByJob[j.id])].push(j); for (const k in g) g[k].sort((a, b) => (a.close_next_at || '').localeCompare(b.close_next_at || '') || String(quotedAt(a, quotesByJob[a.id])).localeCompare(String(quotedAt(b, quotesByJob[b.id])))); return g }, [shown, quotesByJob])
  const total = shown.reduce((t, j) => t + (Number(quotesByJob[j.id]?.total_inc_vat) || 0), 0)

  async function act(body) {
    setError('')
    try { await callClose(body); setSheet(null); onChanged?.() } catch (e) { setError(e.message) }
  }
  const won = (job) => {
    const q = quotesByJob[job.id]
    if (q?.engine === 'v2') navigate(`/pc/surveyor/job/${job.id}/order/${q.id}`)
    else navigate(jobLink ? jobLink(job) : `/office/surveys/jobs/${job.id}`)
  }

  return (
    <div className="px-4 pb-10 pt-4 lg:px-8">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {team && surveyors.length > 1 && <>
          <Chip active={who === 'all'} onClick={() => setWho('all')}>Everyone</Chip>
          {surveyors.map((s) => <Chip key={s.id} active={who === s.id} onClick={() => setWho(s.id)}>{s.name.split(' ')[0]}</Chip>)}
        </>}
        <p className="ml-auto text-sm text-white/50">{shown.length} open · {gbp(total)} inc VAT</p>
      </div>
      {error && <p className="mb-3 rounded-lg bg-status-declined/15 px-3 py-2 text-sm text-status-declined">{error}</p>}
      {shown.length === 0 && <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-10 text-center text-white/50">Nothing to chase. Every quote is answered.</p>}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {BUCKETS.filter((b) => grouped[b.key].length).map((b) => (
          <section key={b.key} className="rounded-2xl border border-white/10 bg-white/[0.03]">
            <header className={`flex items-baseline justify-between rounded-t-2xl px-4 py-2.5 ${b.key === 'stale' ? 'bg-status-declined/20' : b.key === 'help' ? 'bg-status-pending/20' : b.key === 'parked' ? 'bg-white/5' : 'bg-brand-yellow/15'}`}>
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-white">{b.label} <span className="ml-1 text-white/50">{grouped[b.key].length}</span></h2>
              <p className="text-[11px] text-white/45">{b.hint}</p>
            </header>
            <div className="divide-y divide-white/5">
              {grouped[b.key].map((job) => {
                const q = quotesByJob[job.id]; const sent = daysSince(quotedAt(job, q)); const touch = daysSince(job.last_touch_at)
                return (
                  <article key={job.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <button onClick={() => navigate(jobLink ? jobLink(job) : `/office/surveys/jobs/${job.id}`)} className="min-w-0 text-left">
                        <p className="truncate font-bold text-brand-white">{job.customer_name}</p>
                        <p className="truncate text-xs text-white/50">{[job.job_number, job.postcode || job.address || null, team && job.assigned_surveyor_id ? (profilesById[job.assigned_surveyor_id]?.full_name || '').split(' ')[0] : null].filter(Boolean).join(' · ')}</p>
                      </button>
                      <p className="shrink-0 text-right font-extrabold text-brand-white">{q?.total_inc_vat != null ? gbp(q.total_inc_vat) : '–'}</p>
                    </div>
                    <p className="mt-1 text-xs text-white/55">
                      Quoted {sent === 0 ? 'today' : `${sent}d ago`}{touch != null ? ` · last touch ${touch === 0 ? 'today' : `${touch}d ago`}` : ' · no follow-up yet'}{job.close_next_at ? ` · next ${niceDay(job.close_next_at)}` : ''}{job.touch_count ? ` · ${job.touch_count} touch${job.touch_count === 1 ? '' : 'es'}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Btn onClick={() => setSheet({ job, mode: 'touch' })}>Log a touch</Btn>
                      <Btn onClick={() => setSheet({ job, mode: 'park' })}>Park</Btn>
                      <Btn tone="good" onClick={() => won(job)}>Won</Btn>
                      <Btn tone="bad" onClick={() => setSheet({ job, mode: 'lost' })}>Lost</Btn>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      {sheet && <CloseSheet {...sheet} quote={quotesByJob[sheet.job.id]} onClose={() => setSheet(null)} onAct={act} />}
    </div>
  )
}

function CloseSheet({ job, mode, onClose, onAct }) {
  const [channel, setChannel] = useState('call')
  const [note, setNote] = useState('')
  const [nextAt, setNextAt] = useState(mode === 'park' ? addDays(7) : '')
  const [reason, setReason] = useState('price')
  const [noWorks, setNoWorks] = useState(false)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState(null)
  useMemo(() => { supabase.from('job_touches').select('*').eq('job_id', job.id).order('created_at', { ascending: false }).limit(8).then(({ data }) => setHistory(data || [])) }, [job.id])
  const go = async () => {
    setBusy(true)
    if (mode === 'touch') await onAct({ action: 'touch', jobId: job.id, channel, note, nextAt: nextAt || undefined })
    else if (mode === 'park') await onAct({ action: 'park', jobId: job.id, nextAt })
    else await onAct({ action: noWorks ? 'no_works' : 'lost', jobId: job.id, reason, note })
    setBusy(false)
  }
  const quick = [['Tomorrow', 1], ['3 days', 3], ['1 week', 7], ['2 weeks', 14], ['1 month', 30]]
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-2xl bg-neutral-900 p-5 text-brand-white sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <p className="text-xs font-semibold uppercase tracking-wider text-white/40">{job.customer_name} · {job.job_number}</p>
        <h3 className="mt-1 text-lg font-extrabold">{mode === 'touch' ? 'Log a touch' : mode === 'park' ? 'Park until' : 'Close as lost'}</h3>
        {mode === 'touch' && <>
          <div className="mt-3 flex flex-wrap gap-1.5">{CHANNELS.map((c) => <Chip key={c.key} active={channel === c.key} onClick={() => setChannel(c.key)}>{c.label}</Chip>)}</div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="What was said" className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-base outline-none focus:border-brand-yellow" />
          <p className="mt-3 text-xs font-semibold text-white/60">Next action</p>
        </>}
        {mode !== 'lost' && <>
          <div className="mt-2 flex flex-wrap gap-1.5">{quick.map(([l, n]) => <Chip key={l} active={nextAt === addDays(n)} onClick={() => setNextAt(addDays(n))}>{l}</Chip>)}<input type="date" min={today()} value={nextAt} onChange={(e) => setNextAt(e.target.value)} className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-sm outline-none" /></div>
          {mode === 'touch' && <p className="mt-1 text-[11px] text-white/40">Leave blank to keep the current date.</p>}
        </>}
        {mode === 'lost' && <>
          <div className="mt-3 flex flex-wrap gap-1.5">{LOST_REASONS.map((r) => <Chip key={r.key} active={!noWorks && reason === r.key} onClick={() => { setReason(r.key); setNoWorks(false) }}>{r.label}</Chip>)}<Chip active={noWorks} onClick={() => setNoWorks(true)}>No works needed</Chip></div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Anything worth remembering" className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-base outline-none focus:border-brand-yellow" />
        </>}
        {history?.length > 0 && <div className="mt-4 max-h-32 overflow-y-auto rounded-xl bg-white/5 px-3 py-2 text-xs text-white/60">
          {history.map((h) => <p key={h.id} className="py-0.5"><span className="text-white/40">{new Date(h.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span> · {CHANNELS.find((c) => c.key === h.channel)?.label || h.channel}{h.note ? ` · ${h.note}` : ''}{h.next_at ? ` · next ${niceDay(h.next_at)}` : ''}</p>)}
        </div>}
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-xl border border-white/15 py-3 text-sm font-semibold">Cancel</button>
          <button onClick={go} disabled={busy || (mode === 'park' && !nextAt)} className={`flex-1 rounded-xl py-3 text-sm font-bold disabled:opacity-50 ${mode === 'lost' ? 'bg-status-declined text-white' : 'bg-brand-yellow text-brand-black'}`}>{busy ? 'Saving…' : mode === 'touch' ? 'Save' : mode === 'park' ? 'Park' : noWorks ? 'Close, no works' : 'Mark lost'}</button>
        </div>
      </div>
    </div>
  )
}
const Chip = ({ active, onClick, children }) => <button onClick={onClick} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${active ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{children}</button>
const Btn = ({ tone, onClick, children }) => <button onClick={onClick} className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${tone === 'good' ? 'border-status-approved/50 text-status-approved' : tone === 'bad' ? 'border-status-declined/40 text-status-declined' : 'border-white/15 text-white/80'}`}>{children}</button>
