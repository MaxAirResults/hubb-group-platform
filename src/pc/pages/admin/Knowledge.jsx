import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'

// The knowledge base the AI agent + drafting prompts draw on. The office keeps
// these facts correct here; the agent reads them (prices, guarantees, services,
// areas, policies, FAQs). Pinned entries are the "always keep in mind" core.
const CATEGORIES = [
  { key: 'pricing', label: 'Pricing' },
  { key: 'guarantee', label: 'Guarantees' },
  { key: 'service', label: 'Services' },
  { key: 'company', label: 'Company' },
  { key: 'policy', label: 'Policies' },
  { key: 'faq', label: 'FAQs' },
]
const CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]))
const blank = { category: 'faq', title: '', content: '', pinned: false, active: true }

export default function Knowledge() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null) // entry object or 'new'
  const [filter, setFilter] = useState('all')

  async function load() {
    setLoading(true)
    const { data } = await supabase.from('kb_entries').select('*').order('category', { ascending: true }).order('sort', { ascending: true }).order('updated_at', { ascending: false })
    setRows(data || [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const shown = useMemo(() => (filter === 'all' ? rows : rows.filter((r) => r.category === filter)), [rows, filter])
  const grouped = useMemo(() => {
    const g = {}
    for (const r of shown) (g[r.category] ||= []).push(r)
    return g
  }, [shown])

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">Knowledge Base</h1>
          <p className="text-sm text-white/50">Facts the AI assistant uses to answer customers and draft messages. Keep them correct here. Pinned facts are always in mind.</p>
        </div>
        <button onClick={() => setEditing('new')} className="rounded-xl bg-brand-yellow px-4 py-2.5 text-sm font-bold text-brand-black">+ Add fact</button>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        <Chip active={filter === 'all'} onClick={() => setFilter('all')}>All</Chip>
        {CATEGORIES.map((c) => (
          <Chip key={c.key} active={filter === c.key} onClick={() => setFilter(c.key)}>{c.label}</Chip>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-white/40">Loading…</p>
      ) : !shown.length ? (
        <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center">
          <p className="text-sm text-white/50">No facts here yet. Add your pricing, guarantees, services and common answers so the agent gets them right every time.</p>
        </div>
      ) : (
        <div className="space-y-7">
          {Object.entries(grouped).map(([cat, items]) => (
            <section key={cat}>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/40">{CAT_LABEL[cat] || cat}</h2>
              <div className="space-y-2">
                {items.map((r) => (
                  <button key={r.id} onClick={() => setEditing(r)} className={`block w-full rounded-xl border p-4 text-left transition hover:bg-white/5 ${r.active ? 'border-white/10 bg-neutral-900' : 'border-white/5 bg-neutral-900/40 opacity-60'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-bold text-brand-white">{r.title}</p>
                      <div className="flex shrink-0 gap-1.5">
                        {r.pinned && <span className="rounded-full bg-brand-yellow/20 px-2 py-0.5 text-[10px] font-bold uppercase text-brand-yellow">Pinned</span>}
                        {!r.active && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-white/50">Retired</span>}
                      </div>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-white/60">{r.content}</p>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {editing && <Editor entry={editing === 'new' ? blank : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

function Chip({ active, onClick, children }) {
  return (
    <button onClick={onClick} className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${active ? 'bg-brand-yellow text-brand-black' : 'border border-white/15 text-white/60 hover:bg-white/5'}`}>{children}</button>
  )
}

function Editor({ entry, onClose, onSaved }) {
  const [form, setForm] = useState({ ...blank, ...entry })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isNew = !entry.id
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function save() {
    if (!form.title.trim() || !form.content.trim()) { setError('Give it a title and the fact itself.'); return }
    setBusy(true); setError('')
    const payload = { category: form.category, title: form.title.trim(), content: form.content.trim(), pinned: !!form.pinned, active: !!form.active, updated_at: new Date().toISOString() }
    const res = isNew
      ? await supabase.from('kb_entries').insert(payload)
      : await supabase.from('kb_entries').update(payload).eq('id', entry.id)
    setBusy(false)
    if (res.error) { setError(res.error.message); return }
    onSaved()
  }
  async function remove() {
    if (!window.confirm('Delete this fact? To keep it for history but stop the agent using it, set it to Retired instead.')) return
    setBusy(true)
    const { error } = await supabase.from('kb_entries').delete().eq('id', entry.id)
    setBusy(false)
    if (error) { setError(error.message); return }
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div className="w-full max-w-lg rounded-t-2xl border border-white/10 bg-neutral-950 p-6 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-lg font-extrabold text-brand-white">{isNew ? 'Add a fact' : 'Edit fact'}</h2>

        <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-white/40">Category</label>
        <select value={form.category} onChange={(e) => set('category', e.target.value)} className="mb-4 w-full rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm font-semibold text-brand-white outline-none focus:border-brand-yellow">
          {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>

        <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-white/40">Title / question</label>
        <input value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Survey fee" className="mb-4 w-full rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow" />

        <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-white/40">The fact / answer</label>
        <textarea value={form.content} onChange={(e) => set('content', e.target.value)} rows={5} placeholder="Plain English. e.g. The damp survey fee is £399 including VAT, refundable against the cost of works if the customer proceeds." className="mb-4 w-full rounded-xl border border-white/15 bg-neutral-900 px-3 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow" />

        <div className="mb-5 flex gap-5">
          <label className="flex items-center gap-2 text-sm font-semibold text-white/70">
            <input type="checkbox" checked={form.pinned} onChange={(e) => set('pinned', e.target.checked)} className="h-4 w-4 accent-brand-yellow" /> Always keep in mind (pin)
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-white/70">
            <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} className="h-4 w-4 accent-brand-yellow" /> Active
          </label>
        </div>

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
