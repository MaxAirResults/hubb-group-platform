import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import Spinner from '../../components/Spinner'

const TYPES = [
  { value: 'time_off', label: 'Time off', color: '#ef4444' },
  { value: 'busy', label: 'Other survey / busy', color: '#f5c518' },
  { value: 'other', label: 'Other', color: '#3b82f6' },
]
const today = () => new Date().toISOString().slice(0, 10)
const fmt = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

export default function Availability() {
  const { user } = useAuth()
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [start, setStart] = useState(today())
  const [end, setEnd] = useState(today())
  const [type, setType] = useState('time_off')
  const [note, setNote] = useState('')
  const [allDay, setAllDay] = useState(true)
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('12:00')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const { data, error } = await supabase
      .from('surveyor_calendar').select('*').gte('end_date', today()).order('start_date')
    if (error) setError(error.message)
    setEntries(data ?? [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  async function add() {
    if (end < start) { setError('End date can’t be before the start date.'); return }
    if (!allDay && end === start && endTime <= startTime) { setError('End time must be after the start time.'); return }
    setBusy(true); setError('')
    const { error } = await supabase
      .from('surveyor_calendar')
      .insert({
        surveyor_id: user.id, start_date: start, end_date: end, type, note: note || null,
        start_time: allDay ? null : startTime, end_time: allDay ? null : endTime,
      })
    setBusy(false)
    if (error) { setError(error.message); return }
    setNote('')
    load()
  }
  async function del(id) {
    setEntries((e) => e.filter((x) => x.id !== id))
    await supabase.from('surveyor_calendar').delete().eq('id', id)
  }

  const inputCls = 'w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2.5 text-base text-brand-white outline-none focus:border-brand-yellow'

  return (
    <div className="mx-auto max-w-md px-5 py-6">
      <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">My calendar</h1>
      <p className="mb-5 text-sm text-white/50">Tell the office when you’re off or busy with other work.</p>

      <div className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex gap-3">
          <label className="flex-1 text-xs text-white/50">From
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={`mt-1 ${inputCls}`} />
          </label>
          <label className="flex-1 text-xs text-white/50">To
            <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={`mt-1 ${inputCls}`} />
          </label>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm text-white/80">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="h-4 w-4 accent-brand-yellow" />
          All day
        </label>
        {!allDay && (
          <div className="mt-2 flex gap-3">
            <label className="flex-1 text-xs text-white/50">Start time
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={`mt-1 ${inputCls}`} />
            </label>
            <label className="flex-1 text-xs text-white/50">End time
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={`mt-1 ${inputCls}`} />
            </label>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {TYPES.map((t) => (
            <button
              key={t.value}
              onClick={() => setType(t.value)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${type === t.value ? 'border-transparent text-brand-black' : 'border-white/15 text-white/80'}`}
              style={type === t.value ? { backgroundColor: t.color } : undefined}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional) — e.g. Annual leave, Aspect job" className={`mt-3 ${inputCls}`} />
        {error && <p className="mt-2 text-sm text-status-declined">{error}</p>}
        <button onClick={add} disabled={busy} className="mt-3 w-full rounded-xl bg-brand-yellow py-3 text-base font-bold text-brand-black active:brightness-95 disabled:opacity-50">
          {busy ? 'Adding…' : 'Add to calendar'}
        </button>
      </div>

      <h2 className="mb-2 mt-6 text-sm font-bold uppercase tracking-wider text-white/50">Upcoming</h2>
      {loading ? (
        <div className="flex py-6"><Spinner light /></div>
      ) : entries.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-white/50">Nothing booked in. Add time off or busy days above.</p>
      ) : (
        <div className="space-y-2">
          {entries.map((e) => {
            const t = TYPES.find((x) => x.value === e.type) || TYPES[2]
            const range = e.start_date === e.end_date ? fmt(e.start_date) : `${fmt(e.start_date)} → ${fmt(e.end_date)}`
            const times = e.start_time ? ` · ${e.start_time.slice(0, 5)}–${(e.end_time || '').slice(0, 5)}` : ' · All day'
            return (
              <div key={e.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-brand-white">{t.label}</p>
                  <p className="text-xs text-white/50">{range}{times}{e.note ? ` · ${e.note}` : ''}</p>
                </div>
                <button onClick={() => del(e.id)} className="shrink-0 text-xs font-semibold text-status-declined">Remove</button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
