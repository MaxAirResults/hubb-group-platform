import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useStore } from '../data/store'
import { useAuth } from '../context/AuthContext'
import { teamIn, jobsIn } from '../data/queries'

// Add a task: a customer, a short line about the problem, who is on it, when by.
// Used from the To do page and from any job page (which pre-fills the customer).
export default function TaskModal({ divisionId, preset = {}, onClose, onSaved }) {
  const s = useStore()
  const { profile } = useAuth()
  const [title, setTitle] = useState(preset.title || '')
  const [customer, setCustomer] = useState(preset.customer_name || '')
  const [who, setWho] = useState(preset.assigned_to || '')
  const [due, setDue] = useState(preset.due || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const team = useMemo(() => (divisionId ? teamIn(s, divisionId) : s.people).filter((p) => p.active !== false), [s, divisionId])
  const names = useMemo(() => [...new Set(jobsIn(s, divisionId).map((j) => j.customer_name).filter(Boolean))].sort(), [s, divisionId])
  async function save() {
    if (!title.trim()) return setErr('Say what needs sorting.')
    setBusy(true); setErr('')
    const { error } = await supabase.from('tasks').insert({
      division_id: divisionId, title: title.trim(), customer_name: customer.trim() || null,
      job_kind: preset.job_kind || null, job_id: preset.job_id || null,
      assigned_to: who || null, due: due || null, created_by: profile?.id || null,
    })
    setBusy(false)
    if (error) return setErr(error.message)
    onSaved?.(); onClose()
  }
  const cls = 'w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-white outline-none focus:border-white/40'
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/70 p-4 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-neutral-900 p-5" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold text-white">Add to the list</h2>
        <div className="mt-4 space-y-3">
          <label className="block text-xs text-white/60">Customer<input list="task-customers" value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Name" className={`${cls} mt-1`} /><datalist id="task-customers">{names.map((n) => <option key={n} value={n} />)}</datalist></label>
          <label className="block text-xs text-white/60">What needs sorting<textarea autoFocus rows={2} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Chase for a start date, wants Tuesdays" className={`${cls} mt-1`} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-white/60">Who<select value={who} onChange={(e) => setWho(e.target.value)} className={`${cls} mt-1`}><option value="">Anyone in the office</option>{team.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
            <label className="block text-xs text-white/60">By when<input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={`${cls} mt-1`} /></label>
          </div>
          {err && <p className="text-sm text-red-300">{err}</p>}
          <div className="flex gap-3 pt-1">
            <button onClick={onClose} className="flex-1 rounded-xl border border-white/20 py-2.5 text-sm font-semibold text-white">Cancel</button>
            <button onClick={save} disabled={busy} className="flex-1 rounded-xl accent-bg py-2.5 text-sm font-bold text-black disabled:opacity-50">{busy ? 'Adding…' : 'Add'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
