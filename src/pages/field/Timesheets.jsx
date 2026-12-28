import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useStore, answerTimesheet } from '../../data/store'
import { timesheetRows, divisionById } from '../../data/queries'
import { useAuth } from '../../context/AuthContext'
import { fmtMonth, fmtDay, fmtWhen } from '../../lib/dates'
import { Card, Button, Pill } from '../../components/ui'
import { TextArea } from '../../components/form'
import { openPdf, timesheetPdfUrl } from '../../lib/api'

const h = (n) => (Number(n) ? String(Math.round(Number(n) * 100) / 100) : '-')

// The engineer's timesheets, newest first. Each one: the days, the hours,
// and two buttons - it is right, or something is wrong (with a note).
export default function FieldTimesheets() {
  const s = useStore()
  const { profile } = useAuth()
  const [params] = useSearchParams()
  const mine = (s.timesheets || []).filter((t) => t.profile_id === profile.id).sort((a, b) => b.month.localeCompare(a.month) || String(a.division_id).localeCompare(b.division_id))
  const [open, setOpen] = useState(params.get('ts') || mine[0]?.id || null)
  return (
    <>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-xl font-extrabold text-white">Timesheets</h1>
        <Link to="/field/profile" className="text-xs text-white/50">Profile</Link>
      </div>
      {!mine.length && <Card className="p-5 text-sm text-white/55">No timesheets yet. The office publishes one for each month you worked, on the 1st of the month after.</Card>}
      {mine.map((t) => <Sheet key={t.id} t={t} s={s} profile={profile} open={open === t.id} toggle={() => setOpen(open === t.id ? null : t.id)} />)}
    </>
  )
}

function Sheet({ t, s, profile, open, toggle }) {
  const division = divisionById(s, t.division_id)
  const { rows, totals } = timesheetRows(s, t.division_id, profile.id, t.month)
  const [mode, setMode] = useState(null) // 'query'
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const answer = async (action) => {
    setBusy(true); setErr('')
    try { await answerTimesheet(t.id, action, action === 'query' ? note : ''); setMode(null); setNote('') } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const tone = { published: 'grey', sent: 'accent', confirmed: 'green', queried: 'red' }[t.status]
  const label = { published: 'Please check', sent: 'Please check', confirmed: 'Confirmed', queried: 'You said it is wrong' }[t.status]
  return (
    <Card className="mb-3 overflow-hidden">
      <button onClick={toggle} className="flex w-full items-center justify-between px-4 py-3.5 text-left">
        <div>
          <p className="text-sm font-bold text-white">{fmtMonth(t.month)}</p>
          <p className="text-[11px] text-white/40">{division?.name} · {totals.days} {totals.days === 1 ? 'day' : 'days'} · {h(totals.hours)} hours{totals.r2 ? ` (${h(totals.r2)} out of hours)` : ''}</p>
        </div>
        <Pill tone={tone}>{label}</Pill>
      </button>
      {open && (
        <div className="border-t border-white/10 px-4 py-3">
          <ul className="divide-y divide-white/5">
            {rows.map((r) => (
              <li key={r.id} className="flex items-baseline gap-3 py-2 text-xs">
                <span className="w-16 shrink-0 text-white/50">{fmtDay(r.date)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-white/85">{r.kind === 'job' ? `${r.job?.customer_name || 'Job'}${r.job?.postcode ? `, ${r.job.postcode}` : ''}` : `${r.note} (not a job)`}</span>
                  <span className="block text-[11px] text-white/35">{r.kind === 'job' ? [r.start && r.end ? `${r.start}–${r.end}` : '', r.role === 'second' ? 'second engineer' : '', r.r2 ? `${h(r.r2)} hr out of hours` : '', r.note || ''].filter(Boolean).join(' · ') : ''}</span>
                </span>
                <span className="shrink-0 font-semibold tabular text-white">{h(r.hours)} hr</span>
              </li>
            ))}
            {!rows.length && <li className="py-2 text-xs text-white/40">Nothing recorded.</li>}
          </ul>
          <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2 text-xs">
            <span className="text-white/50">Rate 1 {h(totals.r1)} · Rate 2 {h(totals.r2)}</span>
            <span className="font-bold text-white">{h(totals.hours)} hours</span>
          </div>
          <button onClick={() => openPdf(timesheetPdfUrl(t.division_id, profile.id, t.month))} className="mt-2 text-xs text-white/50 underline">Download PDF</button>

          {t.status === 'confirmed' ? (
            <p className="mt-3 text-xs text-emerald-300">You confirmed this {fmtWhen(t.answered_at).toLowerCase()}. If something changes, the office will send it again.</p>
          ) : mode === 'query' ? (
            <div className="mt-3">
              <TextArea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is wrong? e.g. Tuesday 4th was 6 hours not 4, and the 12th is missing" />
              <div className="mt-2 flex gap-2"><Button variant="ghost" onClick={() => setMode(null)}>Back</Button><Button className="flex-1" disabled={busy || !note.trim()} onClick={() => answer('query')}>{busy ? 'Sending…' : 'Send to the office'}</Button></div>
            </div>
          ) : (
            <div className="mt-3">
              {t.status === 'queried' && <p className="mb-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-100">You said: "{t.engineer_note}". The office has it.</p>}
              <div className="flex gap-2"><Button variant="ghost" className="flex-1" disabled={busy} onClick={() => setMode('query')}>Something's wrong</Button><Button className="flex-1" disabled={busy} onClick={() => answer('confirm')}>{busy ? 'Saving…' : 'Looks right'}</Button></div>
            </div>
          )}
          {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
        </div>
      )}
    </Card>
  )
}
