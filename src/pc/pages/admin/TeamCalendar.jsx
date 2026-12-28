import { useCallback, useEffect, useMemo, useState } from 'react'
import { useOutletContext, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

const AVAIL = {
  time_off: { label: 'Time off', color: '#ef4444' },
  busy: { label: 'Other survey / busy', color: '#f97316' },
  other: { label: 'Other', color: '#3b82f6' },
}
const SURVEY_COLOR = '#f5c518'
const WORKS_COLOR = '#2dd4bf'
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const firstName = (n) => (n || '').split(' ')[0] || '—'

// Office month-calendar: booked surveys + surveyor time-off/busy on one grid.
export default function TeamCalendar() {
  const { jobs = [], profilesById = {} } = useOutletContext()
  const navigate = useNavigate()
  const [entries, setEntries] = useState([])
  const [anchor, setAnchor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [selected, setSelected] = useState(ymd(new Date()))

  const surveyors = useMemo(() => Object.values(profilesById).filter((p) => p.role === 'surveyor'), [profilesById])

  const loadEntries = useCallback(async () => {
    const { data } = await supabase.from('surveyor_calendar').select('*')
    setEntries(data ?? [])
  }, [])
  useEffect(() => { loadEntries() }, [loadEntries])

  // Add-entry form (office can book a surveyor off directly)
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState({ surveyor_id: '', start: selected, end: selected, allDay: true, startTime: '09:00', endTime: '12:00', type: 'time_off', note: '' })
  const [saving, setSaving] = useState(false)
  const [formErr, setFormErr] = useState('')
  const setF = (patch) => setForm((f) => ({ ...f, ...patch }))

  function openAdd() {
    setForm((f) => ({ ...f, surveyor_id: f.surveyor_id || surveyors[0]?.id || '', start: selected, end: selected }))
    setFormErr('')
    setShowAdd(true)
  }
  async function addEntry() {
    if (!form.surveyor_id) { setFormErr('Pick a surveyor.'); return }
    if (form.end < form.start) { setFormErr('End date can’t be before the start date.'); return }
    if (!form.allDay && form.end === form.start && form.endTime <= form.startTime) { setFormErr('End time must be after the start time.'); return }
    setSaving(true); setFormErr('')
    const { error } = await supabase.from('surveyor_calendar').insert({
      surveyor_id: form.surveyor_id, start_date: form.start, end_date: form.end, type: form.type,
      note: form.note || null, start_time: form.allDay ? null : form.startTime, end_time: form.allDay ? null : form.endTime,
    })
    setSaving(false)
    if (error) { setFormErr(error.message); return }
    setShowAdd(false); setForm((f) => ({ ...f, note: '' }))
    loadEntries()
  }
  async function removeEntry(id) {
    if (!window.confirm('Remove this calendar entry?')) return
    setEntries((e) => e.filter((x) => x.id !== id))
    await supabase.from('surveyor_calendar').delete().eq('id', id)
  }

  const year = anchor.getFullYear()
  const month = anchor.getMonth()

  // 42-day grid starting on the Monday of the week containing the 1st.
  const days = useMemo(() => {
    const first = new Date(year, month, 1)
    const startDow = (first.getDay() + 6) % 7
    const start = new Date(year, month, 1 - startDow)
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  }, [year, month])

  // Events keyed by day string.
  const eventsByDay = useMemo(() => {
    const m = {}
    const push = (key, ev) => { (m[key] || (m[key] = [])).push(ev) }
    for (const j of jobs) {
      if (!j.survey_date) continue
      push(j.survey_date, {
        kind: 'survey', color: SURVEY_COLOR, time: j.survey_time || '',
        label: j.customer_name, sub: firstName(profilesById[j.assigned_surveyor_id]?.full_name), jobId: j.id,
      })
    }
    // Remedial works — a block across start .. start + days-1.
    for (const j of jobs) {
      if (!j.works_start_date) continue
      const days = Math.max(1, j.works_days || 1)
      let d = new Date(j.works_start_date + 'T00:00:00')
      for (let i = 0; i < days; i++) {
        push(ymd(d), { kind: 'works', color: WORKS_COLOR, time: '', label: j.customer_name, sub: firstName(profilesById[j.assigned_engineer_id]?.full_name), jobId: j.id, dayN: i + 1, days })
        d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
      }
    }
    for (const e of entries) {
      let d = new Date(e.start_date + 'T00:00:00')
      const end = new Date(e.end_date + 'T00:00:00')
      const win = e.start_time ? `${e.start_time.slice(0, 5)}–${(e.end_time || '').slice(0, 5)}` : 'All day'
      while (d <= end) {
        const t = AVAIL[e.type] || AVAIL.other
        push(ymd(d), {
          id: e.id, kind: 'avail', color: t.color, time: e.start_time ? e.start_time.slice(0, 5) : '',
          label: firstName(profilesById[e.surveyor_id]?.full_name), sub: t.label, window: win, note: e.note,
        })
        d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
      }
    }
    const ord = { survey: 0, works: 1, avail: 2 }
    for (const k of Object.keys(m)) m[k].sort((a, b) => (ord[a.kind] - ord[b.kind]) || (a.time || '').localeCompare(b.time || ''))
    return m
  }, [jobs, entries, profilesById])

  const monthLabel = anchor.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const todayKey = ymd(new Date())
  const selectedEvents = eventsByDay[selected] || []

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">Team calendar</h1>
          <p className="text-sm text-white/50">Surveys, remedial works and availability in one view. Tap a day for detail.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setAnchor(new Date(year, month - 1, 1))} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/80 hover:bg-white/5">‹</button>
          <span className="min-w-40 text-center text-sm font-bold text-brand-white">{monthLabel}</span>
          <button onClick={() => setAnchor(new Date(year, month + 1, 1))} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/80 hover:bg-white/5">›</button>
          <button onClick={() => { const d = new Date(); setAnchor(new Date(d.getFullYear(), d.getMonth(), 1)); setSelected(ymd(d)) }} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/70 hover:bg-white/5">Today</button>
          <button onClick={openAdd} className="rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-brand-black">+ Time off / busy</button>
        </div>
      </div>

      {showAdd && (
        <div className="mb-4 rounded-xl border border-brand-yellow/30 bg-white/5 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-brand-white">Add time off / busy</h2>
            <button onClick={() => setShowAdd(false)} className="text-xs font-semibold text-white/50">Cancel</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-white/50">Surveyor
              <select value={form.surveyor_id} onChange={(e) => setF({ surveyor_id: e.target.value })} className="mt-1 block w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-brand-white outline-none focus:border-brand-yellow">
                {surveyors.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
              </select>
            </label>
            <div className="flex gap-3">
              <label className="flex-1 text-xs text-white/50">From
                <input type="date" value={form.start} onChange={(e) => setF({ start: e.target.value })} className="mt-1 block w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-brand-white outline-none focus:border-brand-yellow" />
              </label>
              <label className="flex-1 text-xs text-white/50">To
                <input type="date" value={form.end} onChange={(e) => setF({ end: e.target.value })} className="mt-1 block w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-brand-white outline-none focus:border-brand-yellow" />
              </label>
            </div>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm text-white/80">
            <input type="checkbox" checked={form.allDay} onChange={(e) => setF({ allDay: e.target.checked })} className="h-4 w-4 accent-brand-yellow" /> All day
          </label>
          {!form.allDay && (
            <div className="mt-2 flex gap-3">
              <label className="flex-1 text-xs text-white/50">Start time
                <input type="time" value={form.startTime} onChange={(e) => setF({ startTime: e.target.value })} className="mt-1 block w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-brand-white outline-none focus:border-brand-yellow" />
              </label>
              <label className="flex-1 text-xs text-white/50">End time
                <input type="time" value={form.endTime} onChange={(e) => setF({ endTime: e.target.value })} className="mt-1 block w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-brand-white outline-none focus:border-brand-yellow" />
              </label>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(AVAIL).map(([k, t]) => (
              <button key={k} onClick={() => setF({ type: k })} className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${form.type === k ? 'border-transparent text-brand-black' : 'border-white/15 text-white/80'}`} style={form.type === k ? { backgroundColor: t.color } : undefined}>{t.label}</button>
            ))}
          </div>
          <input value={form.note} onChange={(e) => setF({ note: e.target.value })} placeholder="Note (optional)" className="mt-3 block w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-brand-white placeholder-white/30 outline-none focus:border-brand-yellow" />
          {formErr && <p className="mt-2 text-sm text-status-declined">{formErr}</p>}
          <button onClick={addEntry} disabled={saving} className="mt-3 rounded-lg bg-brand-yellow px-4 py-2 text-sm font-bold text-brand-black disabled:opacity-50">{saving ? 'Saving…' : 'Add to calendar'}</button>
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-4 text-xs text-white/60">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: SURVEY_COLOR }} /> Survey booked</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: WORKS_COLOR }} /> Remedial works</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: AVAIL.time_off.color }} /> Time off</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: AVAIL.busy.color }} /> Busy</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: AVAIL.other.color }} /> Other</span>
      </div>

      {/* Month grid */}
      <div className="overflow-hidden rounded-xl border border-white/10">
        <div className="grid grid-cols-7 bg-white/5 text-center text-xs font-semibold uppercase tracking-wider text-white/50">
          {DOW.map((d) => <div key={d} className="py-2">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const key = ymd(d)
            const inMonth = d.getMonth() === month
            const evs = eventsByDay[key] || []
            const isToday = key === todayKey
            const isSel = key === selected
            return (
              <button
                key={key}
                onClick={() => setSelected(key)}
                className={`min-h-20 border-b border-r border-white/5 p-1.5 text-left align-top last:border-r-0 ${inMonth ? '' : 'opacity-35'} ${isSel ? 'bg-brand-yellow/10 ring-1 ring-inset ring-brand-yellow/50' : 'hover:bg-white/5'}`}
              >
                <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${isToday ? 'bg-brand-yellow text-brand-black' : 'text-white/60'}`}>{d.getDate()}</span>
                <div className="mt-1 space-y-0.5">
                  {evs.slice(0, 3).map((ev, i) => (
                    <div key={i} className="flex items-center gap-1 truncate rounded px-1 py-0.5 text-[10px] font-semibold" style={{ background: ev.color + '22', color: ev.color }}>
                      <span className="hidden truncate sm:inline">{ev.time ? ev.time + ' ' : ''}{ev.label}</span>
                      <span className="h-1.5 w-1.5 rounded-full sm:hidden" style={{ background: ev.color }} />
                    </div>
                  ))}
                  {evs.length > 3 && <div className="px-1 text-[10px] text-white/40">+{evs.length - 3} more</div>}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Selected day detail */}
      <div className="mt-5">
        <h2 className="mb-2 text-sm font-bold text-brand-white">
          {new Date(selected + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </h2>
        {selectedEvents.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-white/50">Nothing on this day.</p>
        ) : (
          <div className="max-w-2xl space-y-2">
            {selectedEvents.map((ev, i) => (
              <div
                key={i}
                onClick={() => ev.jobId && navigate(`/office/surveys/job/${ev.jobId}`)}
                className={`flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3 ${ev.jobId ? 'cursor-pointer hover:bg-white/[0.07]' : ''}`}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: ev.color }} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-brand-white">
                    {ev.kind === 'survey' ? `${ev.time ? ev.time + ' — ' : ''}Survey: ${ev.label}`
                      : ev.kind === 'works' ? `Works: ${ev.label}${ev.days > 1 ? ` (day ${ev.dayN} of ${ev.days})` : ''}`
                        : `${ev.label} · ${ev.sub}`}
                  </p>
                  <p className="text-xs text-white/50">
                    {ev.kind === 'survey' ? `Surveyor: ${ev.sub}`
                      : ev.kind === 'works' ? `Engineer: ${ev.sub || 'unassigned'}`
                        : `${ev.window}${ev.note ? ' · ' + ev.note : ''}`}
                  </p>
                </div>
                {ev.kind === 'avail' ? (
                  <button onClick={(e) => { e.stopPropagation(); removeEntry(ev.id) }} className="shrink-0 text-xs font-semibold text-status-declined">Remove</button>
                ) : (
                  <span className="shrink-0 text-xs font-semibold text-brand-yellow">Open ›</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
