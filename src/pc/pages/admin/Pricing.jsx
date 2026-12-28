import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import Spinner from '../../components/Spinner'
import { formatGBP, categoryLabel, UNITS } from '../../lib/money'

const blank = { category: '', description: '', specification: '', unit: 'item', unit_price: '' }

export default function Pricing() {
  const { role } = useAuth()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [cat, setCat] = useState('all')
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState(null) // template object | 'new' | null
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('pricing_templates')
      .select('*')
      .order('category', { ascending: true })
      .order('description', { ascending: true })
    if (error) setError(error.message)
    setRows(data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const categories = useMemo(
    () => [...new Set(rows.map((r) => r.category))].sort(),
    [rows]
  )

  const visible = rows.filter(
    (r) => (cat === 'all' || r.category === cat) && (showInactive || r.active)
  )

  if (!['admin', 'owner', 'manager'].includes(role)) {
    return (
      <div className="p-8">
        <h1 className="text-2xl font-extrabold text-brand-white">Pricing Templates</h1>
        <p className="mt-4 rounded-xl border border-white/10 bg-white/5 p-5 text-sm text-white/50">
          This section is available to managers only.
        </p>
      </div>
    )
  }

  async function toggleActive(t) {
    setRows((prev) => prev.map((r) => (r.id === t.id ? { ...r, active: !r.active } : r)))
    await supabase.from('pricing_templates').update({ active: !t.active }).eq('id', t.id)
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-brand-white">
          Pricing Templates
          <span className="ml-2 text-lg font-semibold text-white/40">({visible.length})</span>
        </h1>
        <button
          onClick={() => setEditing('new')}
          className="rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-bold text-brand-black active:brightness-95"
        >
          + Add template
        </button>
      </div>

      {error && (
        <p className="mb-4 rounded-lg bg-status-declined/15 px-3 py-2 text-sm text-status-declined">{error}</p>
      )}

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterPill active={cat === 'all'} onClick={() => setCat('all')}>All</FilterPill>
        {categories.map((c) => (
          <FilterPill key={c} active={cat === c} onClick={() => setCat(c)}>
            {categoryLabel(c)}
          </FilterPill>
        ))}
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-white/60">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="h-4 w-4 accent-brand-yellow"
          />
          Show inactive
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Spinner light /></div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-white/5 text-xs uppercase tracking-wider text-white/50">
              <tr>
                <Th>Category</Th>
                <Th>Description</Th>
                <Th>Unit</Th>
                <Th className="text-right">Unit Price</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {visible.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-white/50">No templates.</td></tr>
              ) : (
                visible.map((t) => (
                  <tr key={t.id} className={`bg-neutral-950 ${!t.active ? 'opacity-50' : ''}`}>
                    <Td className="text-white/70">{categoryLabel(t.category)}</Td>
                    <Td>
                      <p className="font-semibold text-brand-white">{t.description}</p>
                      {t.specification && <p className="text-xs text-white/50">{t.specification}</p>}
                    </Td>
                    <Td className="text-white/70">{t.unit}</Td>
                    <Td className="text-right font-semibold text-brand-white">{formatGBP(t.unit_price)}</Td>
                    <Td className="text-right">
                      <div className="flex justify-end gap-2">
                        <button onClick={() => setEditing(t)} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-brand-white hover:bg-white/5">Edit</button>
                        <button
                          onClick={() => toggleActive(t)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${t.active ? 'border border-status-declined/40 text-status-declined' : 'border border-status-approved/40 text-status-approved'}`}
                        >
                          {t.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </Td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <EditModal
          template={editing === 'new' ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }}
          onError={setError}
        />
      )}
    </div>
  )
}

function EditModal({ template, categories, onClose, onSaved, onError }) {
  const [form, setForm] = useState(template ? { ...template } : { ...blank })
  const [saving, setSaving] = useState(false)
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function save() {
    if (!form.category.trim() || !form.description.trim() || form.unit_price === '') {
      onError('Category, description and price are required.')
      return
    }
    setSaving(true)
    onError('')
    const payload = {
      category: form.category.trim(),
      description: form.description.trim(),
      specification: form.specification?.trim() || null,
      unit: form.unit,
      unit_price: Number(form.unit_price),
    }
    const res = template
      ? await supabase.from('pricing_templates').update(payload).eq('id', template.id)
      : await supabase.from('pricing_templates').insert({ ...payload, active: true })
    setSaving(false)
    if (res.error) return onError(res.error.message)
    onSaved()
  }

  const inputCls = 'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-brand-white outline-none focus:border-brand-yellow'

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-neutral-900 p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-lg font-bold text-brand-white">
          {template ? 'Edit template' : 'New template'}
        </h2>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-white/70">Category</label>
            <input list="cats" value={form.category} onChange={(e) => set('category', e.target.value)} placeholder="e.g. ventilation" className={inputCls} />
            <datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-white/70">Description</label>
            <input value={form.description} onChange={(e) => set('description', e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-white/70">Specification</label>
            <textarea rows={2} value={form.specification ?? ''} onChange={(e) => set('specification', e.target.value)} className={inputCls} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-white/70">Unit</label>
              <select value={form.unit} onChange={(e) => set('unit', e.target.value)} className={inputCls}>
                {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-white/70">Unit price (£)</label>
              <input type="number" inputMode="decimal" value={form.unit_price} onChange={(e) => set('unit_price', e.target.value)} className={inputCls} />
            </div>
          </div>
        </div>
        <div className="mt-6 flex gap-3">
          <button onClick={onClose} disabled={saving} className="flex-1 rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white disabled:opacity-50">Cancel</button>
          <button onClick={save} disabled={saving} className="flex-1 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-60">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

function FilterPill({ active, onClick, children }) {
  return (
    <button onClick={onClick} className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${active ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70 hover:bg-white/15'}`}>
      {children}
    </button>
  )
}
function Th({ children, className = '' }) {
  return <th className={`px-4 py-3 font-semibold ${className}`}>{children}</th>
}
function Td({ children, className = '' }) {
  return <td className={`px-4 py-3 align-top ${className}`}>{children}</td>
}
