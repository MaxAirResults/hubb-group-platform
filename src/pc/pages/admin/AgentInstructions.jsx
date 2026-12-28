import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'

// Where Max trains the agent without code: standing RULES it always follows, a
// TEMPLATE library of reusable messages, and SOP playbooks for set situations.
const KINDS = [
  { key: 'rule', label: 'Rules', one: 'rule', blurb: 'Standing instructions the agent always follows on every message.' },
  { key: 'template', label: 'Templates', one: 'template', blurb: 'Reusable message wording the agent pulls in and adapts.' },
  { key: 'sop', label: 'SOPs', one: 'SOP', blurb: 'Step-by-step playbooks the agent follows for a given situation.' },
]
const KIND = Object.fromEntries(KINDS.map((k) => [k.key, k]))
const blank = { kind: 'rule', title: '', content: '', trigger: '', active: true }

export default function AgentInstructions() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState('rule')
  const [editing, setEditing] = useState(null)

  async function load() {
    setLoading(true)
    const { data } = await supabase.from('agent_directives').select('*').order('sort', { ascending: true }).order('updated_at', { ascending: false })
    setRows(data || [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const shown = useMemo(() => rows.filter((r) => r.kind === tab), [rows, tab])
  const count = (k) => rows.filter((r) => r.kind === k).length

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">Agent Instructions</h1>
          <p className="text-sm text-white/50">Train the WhatsApp agent: the rules it follows, your message templates, and step-by-step SOPs.</p>
        </div>
        <button onClick={() => setEditing({ ...blank, kind: tab })} className="rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-bold text-brand-black">+ Add {KIND[tab].one}</button>
      </div>

      <div className="mb-4 flex gap-2">
        {KINDS.map((k) => (
          <button key={k.key} onClick={() => setTab(k.key)} className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${tab === k.key ? 'bg-brand-yellow text-brand-black' : 'border border-white/15 text-white/60 hover:bg-white/5'}`}>
            {k.label}{count(k.key) ? ` (${count(k.key)})` : ''}
          </button>
        ))}
      </div>
      <p className="mb-5 text-xs text-white/40">{KIND[tab].blurb}</p>

      {loading ? (
        <p className="text-sm text-white/40">Loading…</p>
      ) : !shown.length ? (
        <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center">
          <p className="text-sm text-white/50">No {KIND[tab].label.toLowerCase()} yet. Add one and the agent will use it straight away.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {shown.map((r) => (
            <button key={r.id} onClick={() => setEditing(r)} className={`block w-full rounded-xl border p-4 text-left transition hover:bg-white/5 ${r.active ? 'border-white/10 bg-neutral-900' : 'border-white/5 bg-neutral-900/40 opacity-60'}`}>
              <div className="flex items-start justify-between gap-3">
                <p className="font-bold text-brand-white">{r.title}</p>
                {!r.active && <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-white/50">Off</span>}
              </div>
              {r.trigger && <p className="mt-0.5 text-xs font-semibold text-brand-yellow/80">When: {r.trigger}</p>}
              <p className="mt-1 whitespace-pre-wrap text-sm text-white/60">{r.content}</p>
            </button>
          ))}
        </div>
      )}

      {editing && <Editor entry={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

function Editor({ entry, onClose, onSaved }) {
  const [form, setForm] = useState({ ...blank, ...entry })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isNew = !entry.id
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const showTrigger = form.kind === 'template' || form.kind === 'sop'

  async function save() {
    if (!form.title.trim() || !form.content.trim()) { setError('Give it a title and the content.'); return }
    setBusy(true); setError('')
    const payload = { kind: form.kind, title: form.title.trim(), content: form.content.trim(), trigger: showTrigger ? (form.trigger?.trim() || null) : null, active: !!form.active, updated_at: new Date().toISOString() }
    const res = isNew ? await supabase.from('agent_directives').insert(payload) : await supabase.from('agent_directives').update(payload).eq('id', entry.id)
    setBusy(false)
    if (res.error) { setError(res.error.message); return }
    onSaved()
  }
  async function remove() {
    if (!window.confirm('Delete this? To keep it but stop the agent using it, switch it Off instead.')) return
    setBusy(true)
    const { error } = await supabase.from('agent_directives').delete().eq('id', entry.id)
    setBusy(false)
    if (error) { setError(error.message); return }
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div className="w-full max-w-lg rounded-t-2xl border border-white/10 bg-neutral-950 p-6 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-lg font-extrabold text-brand-white">{isNew ? `Add ${KIND[form.kind].one}` : `Edit ${KIND[form.kind].one}`}</h2>

        <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-white/40">Type</label>
        <select value={form.kind} onChange={(e) => set('kind', e.target.value)} className="mb-4 w-full rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm font-semibold text-brand-white outline-none focus:border-brand-yellow">
          {KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>

        <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-white/40">{form.kind === 'rule' ? 'The rule (short)' : 'Name'}</label>
        <input value={form.title} onChange={(e) => set('title', e.target.value)} placeholder={form.kind === 'rule' ? 'e.g. Never discount without checking with me' : form.kind === 'template' ? 'e.g. Booking confirmation' : 'e.g. New enquiry to survey booking'} className="mb-4 w-full rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow" />

        {showTrigger && (
          <>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-white/40">When to use it</label>
            <input value={form.trigger} onChange={(e) => set('trigger', e.target.value)} placeholder={form.kind === 'template' ? 'e.g. confirming a customer is going ahead' : 'e.g. a brand-new enquiry comes in'} className="mb-4 w-full rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow" />
          </>
        )}

        <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-white/40">{form.kind === 'rule' ? 'Detail (optional)' : form.kind === 'template' ? 'The message wording' : 'The steps'}</label>
        <textarea value={form.content} onChange={(e) => set('content', e.target.value)} rows={form.kind === 'rule' ? 3 : 6} placeholder={form.kind === 'sop' ? '1. ...\n2. ...\n3. ...' : ''} className="mb-4 w-full rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow" />

        <label className="mb-5 flex items-center gap-2 text-sm font-semibold text-white/70">
          <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} className="h-4 w-4 accent-brand-yellow" /> Active (agent uses it)
        </label>

        {error && <p className="mb-3 text-sm text-status-declined">{error}</p>}

        <div className="flex items-center justify-between gap-3">
          {!isNew ? <button onClick={remove} disabled={busy} className="text-sm font-semibold text-status-declined disabled:opacity-50">Delete</button> : <span />}
          <div className="flex gap-2">
            <button onClick={onClose} disabled={busy} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-white/70">Cancel</button>
            <button onClick={save} disabled={busy} className="rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-bold text-brand-black disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
