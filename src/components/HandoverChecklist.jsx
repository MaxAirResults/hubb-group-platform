import { useState } from 'react'
import { supabase } from '../lib/supabase'

const ITEMS = [
  ['access', 'Access and keys agreed with the customer'],
  ['parking', 'Parking and permits sorted'],
  ['materials', 'Materials and plant listed and ordered'],
  ['expectations', 'Customer knows the start date, how many days, and what to move'],
  ['scope', 'Scope, sketch and photos from the survey read by the crew lead'],
  ['deposit', 'Deposit confirmed as received'],
  ['guarantee', 'Guarantee and exclusions checked against the order form'],
]

// Lewis's handover from the surveyor. Lives on the works job so the surveyor and the crew never have the same conversation twice.
export default function HandoverChecklist({ job, canEdit }) {
  const [state, setState] = useState(job.handover || {})
  const [saving, setSaving] = useState(false)
  const done = ITEMS.filter(([k]) => state[k]?.done).length
  const save = async (next) => {
    setState(next); setSaving(true)
    await supabase.from('jobs').update({ handover: next }).eq('id', job.id)
    setSaving(false)
  }
  const toggle = (k) => save({ ...state, [k]: { ...(state[k] || {}), done: !state[k]?.done, at: new Date().toISOString() } })
  const note = (k, v) => setState({ ...state, [k]: { ...(state[k] || {}), note: v } })
  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-white">Handover from survey</h2>
        <span className={`text-xs font-semibold ${done === ITEMS.length ? 'text-status-approved' : 'text-white/50'}`}>{done}/{ITEMS.length}{saving ? ' · saving' : ''}</span>
      </div>
      <ul className="mt-3 divide-y divide-white/5">
        {ITEMS.map(([k, label]) => (
          <li key={k} className="flex items-start gap-3 py-2">
            <input type="checkbox" checked={Boolean(state[k]?.done)} disabled={!canEdit} onChange={() => toggle(k)} className="mt-1 h-4 w-4 accent-brand-yellow" />
            <div className="min-w-0 flex-1">
              <p className={`text-sm ${state[k]?.done ? 'text-white/50 line-through' : 'text-brand-white'}`}>{label}</p>
              {canEdit && <input value={state[k]?.note || ''} onChange={(e) => note(k, e.target.value)} onBlur={() => save(state)} placeholder="Note" className="mt-1 w-full rounded-lg border border-white/10 bg-transparent px-2 py-1 text-xs text-white/80 outline-none focus:border-brand-yellow" />}
              {!canEdit && state[k]?.note && <p className="text-xs text-white/50">{state[k].note}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
