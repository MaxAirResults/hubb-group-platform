import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import Spinner from '../../components/Spinner'
import { UNITS, unitLabel, gbp, parseCsv, toCsv, unitIn, slugify } from '../../lib/pricelist'

const ADMIN = ['admin', 'owner']
const blank = { category: '', code: '', description: '', specification: '', unit: 'each', unit_price: '', vat_rate: 20, min_charge: '', included: '', not_included: '', guarantee: '', notes: '', active: true, cost: '' }
const inputCls = 'w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow'

// The price list. Admins add, edit, deactivate, import from CSV, manage
// categories and see who changed what. Surveyors and managers can look.
export default function PriceList() {
  const { role } = useAuth()
  const canEdit = ADMIN.includes(role)
  const [items, setItems] = useState([])
  const [cats, setCats] = useState([])
  const [costs, setCosts] = useState({})
  const [people, setPeople] = useState({})
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState(null)   // item | 'new'
  const [importing, setImporting] = useState(null) // { rows, plan }
  const [catsOpen, setCatsOpen] = useState(false)
  const [histOpen, setHistOpen] = useState(false)

  const load = useCallback(async () => {
    const [{ data: its, error: e1 }, { data: cs }, { data: cost }, { data: ppl }, { data: hist }] = await Promise.all([
      supabase.from('pricing_templates').select('*').order('sort').order('description'),
      supabase.from('price_categories').select('*').order('sort'),
      canEdit ? supabase.from('price_item_costs').select('*') : Promise.resolve({ data: [] }),
      supabase.from('pc_profiles').select('id, full_name'),
      supabase.from('price_history').select('*').order('changed_at', { ascending: false }).limit(80),
    ])
    if (e1) setError(e1.message)
    setItems(its || []); setCats(cs || [])
    setCosts(Object.fromEntries((cost || []).map((c) => [c.item_id, c])))
    setPeople(Object.fromEntries((ppl || []).map((p) => [p.id, p.full_name])))
    setHistory(hist || [])
    setLoading(false)
  }, [canEdit])
  useEffect(() => { load() }, [load])

  const catName = (slug) => cats.find((c) => c.slug === slug)?.name || slug
  const visible = useMemo(() => items.filter((i) => (cat === 'all' || i.category === cat) && (showInactive || i.active) &&
    (!q || `${i.description} ${i.specification || ''} ${i.code || ''}`.toLowerCase().includes(q.toLowerCase()))), [items, cat, showInactive, q])
  const unpriced = items.filter((i) => i.active && i.unit_price == null).length

  async function toggleActive(it) {
    setItems((p) => p.map((r) => (r.id === it.id ? { ...r, active: !r.active } : r)))
    const { error: e } = await supabase.from('pricing_templates').update({ active: !it.active }).eq('id', it.id)
    if (e) { setError(e.message); load() }
  }

  function exportCsv() {
    const rows = items.map((i) => ({ category: catName(i.category), code: i.code || '', name: i.description, description: i.specification || '', unit: unitLabel(i.unit), price_ex_vat: i.unit_price ?? '', vat_rate: i.vat_rate ?? 20, minimum_charge: i.min_charge ?? '', included: i.included || '', not_included: i.not_included || '', guarantee: i.guarantee || '', cost_price: costs[i.id]?.cost ?? '', notes: i.notes || '', active: i.active ? 'yes' : 'no' }))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' })); a.download = `hubb-price-list-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
  }

  async function pickCsv(e) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    const rows = parseCsv(await f.text())
    const plan = { create: [], update: [], skip: [], newCats: new Set() }
    for (const [i, r] of rows.entries()) {
      const name = r.name || r.description_name || ''
      if (!name) { plan.skip.push({ row: i + 2, why: 'no name' }); continue }
      const catIn = r.category || ''
      if (!catIn) { plan.skip.push({ row: i + 2, why: 'no category' }); continue }
      const slug = cats.find((c) => c.name.toLowerCase() === catIn.toLowerCase() || c.slug === slugify(catIn))?.slug || slugify(catIn)
      if (!cats.some((c) => c.slug === slug)) plan.newCats.add(JSON.stringify({ slug, name: catIn }))
      const unit = unitIn(r.unit)
      if (!unit) { plan.skip.push({ row: i + 2, why: `unit "${r.unit}" not recognised (use each, linear metre, square metre, day, fixed)` }); continue }
      const price = r.price_ex_vat === '' ? null : Number(String(r.price_ex_vat).replace(/[£,]/g, ''))
      if (price != null && Number.isNaN(price)) { plan.skip.push({ row: i + 2, why: `bad price "${r.price_ex_vat}"` }); continue }
      const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(/[£,%]/g, '')))
      const existing = (r.code && items.find((it) => (it.code || '').toLowerCase() === r.code.toLowerCase())) || items.find((it) => it.description.toLowerCase() === name.toLowerCase() && it.category === slug)
      const row = { category: slug, code: r.code || null, description: name, specification: r.description || null, unit, unit_price: price, vat_rate: num(r.vat_rate) ?? 20, min_charge: num(r.minimum_charge), included: r.included || null, not_included: r.not_included || null, guarantee: r.guarantee || null, notes: r.notes || null, active: !/^(no|false|0|inactive)$/i.test(r.active || 'yes') }
      const cost = num(r.cost_price)
      ;(existing ? plan.update : plan.create).push({ ...row, id: existing?.id, cost })
    }
    setImporting({ rows, plan })
  }

  async function runImport() {
    const { plan } = importing
    setError('')
    for (const c of plan.newCats) { const { slug, name } = JSON.parse(c); await supabase.from('price_categories').upsert({ slug, name, sort: 90 }, { onConflict: 'slug' }) }
    for (const r of [...plan.create, ...plan.update]) {
      const { cost, id, ...row } = r
      const res = id ? await supabase.from('pricing_templates').update(row).eq('id', id).select('id').single() : await supabase.from('pricing_templates').insert(row).select('id').single()
      if (res.error) { setError(`${row.description}: ${res.error.message}`); continue }
      if (cost != null) await supabase.from('price_item_costs').upsert({ item_id: res.data.id, cost }, { onConflict: 'item_id' })
    }
    setImporting(null); load()
  }

  return (
    <div className="p-5 lg:p-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-brand-white">Price list <span className="ml-1 text-lg font-semibold text-white/40">({visible.length})</span></h1>
          {unpriced > 0 && <p className="mt-1 text-sm text-status-pending">{unpriced} active item{unpriced === 1 ? '' : 's'} without a price. They cannot go on a quote until priced.</p>}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setCatsOpen(true)} className={btnGhost}>Categories</button>
            <button onClick={() => setHistOpen(true)} className={btnGhost}>History</button>
            <button onClick={exportCsv} className={btnGhost}>Export CSV</button>
            <label className={`${btnGhost} cursor-pointer`}>Import CSV<input type="file" accept=".csv,text/csv" className="hidden" onChange={pickCsv} /></label>
            <button onClick={() => setEditing('new')} className="rounded-xl bg-brand-yellow px-4 py-2 text-sm font-bold text-brand-black">+ Add item</button>
          </div>
        )}
      </div>
      {error && <p className="mb-4 rounded-lg bg-status-declined/15 px-3 py-2 text-sm text-status-declined">{error}</p>}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-brand-white outline-none focus:border-brand-yellow sm:w-64" />
        <Pill active={cat === 'all'} onClick={() => setCat('all')}>All</Pill>
        {cats.filter((c) => c.active).map((c) => <Pill key={c.slug} active={cat === c.slug} onClick={() => setCat(c.slug)}>{c.name}</Pill>)}
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-white/60"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="h-4 w-4 accent-brand-yellow" />Show inactive</label>
      </div>

      {loading ? <div className="flex justify-center py-16"><Spinner light /></div> : (
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-white/5 text-xs uppercase tracking-wider text-white/50"><tr>
              <Th>Category</Th><Th>Item</Th><Th>Unit</Th><Th className="text-right">Price ex VAT</Th><Th className="text-right">Min</Th><Th className="text-right">VAT</Th>{canEdit && <Th className="text-right">Cost</Th>}<Th>Guarantee</Th>{canEdit && <Th className="text-right">Actions</Th>}
            </tr></thead>
            <tbody className="divide-y divide-white/5">
              {visible.length === 0 ? <tr><td colSpan={9} className="px-4 py-10 text-center text-white/50">Nothing here yet.</td></tr> : visible.map((t) => (
                <tr key={t.id} className={`bg-neutral-950 ${!t.active ? 'opacity-50' : ''}`}>
                  <Td className="text-white/70">{catName(t.category)}</Td>
                  <Td><p className="font-semibold text-brand-white">{t.code ? <span className="mr-1.5 text-xs text-white/40">{t.code}</span> : null}{t.description}</p>{t.specification && <p className="text-xs text-white/50">{t.specification}</p>}</Td>
                  <Td className="text-white/70">{unitLabel(t.unit)}</Td>
                  <Td className="text-right font-semibold text-brand-white">{t.unit_price == null ? <span className="rounded bg-status-pending/20 px-1.5 py-0.5 text-xs font-bold text-status-pending">To price</span> : gbp(t.unit_price)}</Td>
                  <Td className="text-right text-white/70">{t.min_charge != null ? gbp(t.min_charge) : '–'}</Td>
                  <Td className="text-right text-white/70">{t.vat_rate ?? 20}%</Td>
                  {canEdit && <Td className="text-right text-white/70">{costs[t.id]?.cost != null ? gbp(costs[t.id].cost) : '–'}</Td>}
                  <Td className="max-w-[160px] truncate text-white/60">{t.guarantee || '–'}</Td>
                  {canEdit && <Td className="text-right"><div className="flex justify-end gap-2">
                    <button onClick={() => setEditing(t)} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-brand-white hover:bg-white/5">Edit</button>
                    <button onClick={() => toggleActive(t)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${t.active ? 'border border-status-declined/40 text-status-declined' : 'border border-status-approved/40 text-status-approved'}`}>{t.active ? 'Deactivate' : 'Activate'}</button>
                  </div></Td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <EditItem item={editing === 'new' ? null : editing} cost={editing === 'new' ? null : costs[editing.id]} cats={cats} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} onError={setError} />}
      {importing && (
        <Modal title="Import price list" onClose={() => setImporting(null)}>
          <ul className="space-y-1 text-sm text-white/80">
            <li><b className="text-brand-white">{importing.plan.create.length}</b> new item{importing.plan.create.length === 1 ? '' : 's'}</li>
            <li><b className="text-brand-white">{importing.plan.update.length}</b> existing item{importing.plan.update.length === 1 ? '' : 's'} updated (matched by code, or name + category)</li>
            {importing.plan.newCats.size > 0 && <li><b className="text-brand-white">{importing.plan.newCats.size}</b> new categor{importing.plan.newCats.size === 1 ? 'y' : 'ies'}: {[...importing.plan.newCats].map((c) => JSON.parse(c).name).join(', ')}</li>}
            {importing.plan.skip.length > 0 && <li className="text-status-pending">{importing.plan.skip.length} row{importing.plan.skip.length === 1 ? '' : 's'} skipped: {importing.plan.skip.map((s) => `row ${s.row} (${s.why})`).join(', ')}</li>}
            <li className="text-white/50">Blank prices import as "to price". Every change is recorded in History.</li>
          </ul>
          <div className="mt-5 flex gap-3"><button onClick={() => setImporting(null)} className={`${btnGhost} flex-1`}>Cancel</button><button onClick={runImport} disabled={!importing.plan.create.length && !importing.plan.update.length} className="flex-1 rounded-xl bg-brand-yellow py-2.5 text-sm font-bold text-brand-black disabled:opacity-50">Import</button></div>
        </Modal>
      )}
      {catsOpen && <Categories cats={cats} onClose={() => { setCatsOpen(false); load() }} onError={setError} />}
      {histOpen && <History rows={history} items={items} people={people} onClose={() => setHistOpen(false)} />}
    </div>
  )
}

// Declared once, outside EditItem, so inputs keep focus between keystrokes.
const L = ({ l, k, f, set, children }) => <label className="block text-xs font-medium text-white/60">{l}<div className="mt-1">{children || <input value={f[k] ?? ''} onChange={set(k)} className={inputCls} />}</div></label>

function EditItem({ item, cost, cats, onClose, onSaved, onError }) {
  const [f, setF] = useState(item ? { ...blank, ...item, unit_price: item.unit_price ?? '', min_charge: item.min_charge ?? '', cost: cost?.cost ?? '' } : { ...blank, category: cats[0]?.slug || '' })
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  async function save() {
    if (!f.category || !f.description.trim()) return onError('Category and name are required.')
    setSaving(true); onError('')
    const num = (v) => (v === '' || v == null ? null : Number(v))
    const row = { category: f.category, code: f.code?.trim() || null, description: f.description.trim(), specification: f.specification?.trim() || null, unit: f.unit, unit_price: num(f.unit_price), vat_rate: num(f.vat_rate) ?? 20, min_charge: num(f.min_charge), included: f.included?.trim() || null, not_included: f.not_included?.trim() || null, guarantee: f.guarantee?.trim() || null, notes: f.notes?.trim() || null, active: Boolean(f.active) }
    const res = item ? await supabase.from('pricing_templates').update(row).eq('id', item.id).select('id').single() : await supabase.from('pricing_templates').insert(row).select('id').single()
    if (res.error) { setSaving(false); return onError(res.error.message) }
    if (f.cost !== '' && f.cost != null) await supabase.from('price_item_costs').upsert({ item_id: res.data.id, cost: Number(f.cost) }, { onConflict: 'item_id' })
    else if (cost) await supabase.from('price_item_costs').delete().eq('item_id', res.data.id)
    setSaving(false); onSaved()
  }
  return (
    <Modal title={item ? 'Edit item' : 'New item'} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <L l="Category" k="category" f={f} set={set}><select value={f.category} onChange={set('category')} className={inputCls}>{cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></L>
        <L l="Code (optional)" k="code" f={f} set={set} />
        <div className="sm:col-span-2"><L l="Name (what the customer sees)" k="description" f={f} set={set} /></div>
        <div className="sm:col-span-2"><L l="Plain-English description" k="specification" f={f} set={set}><textarea rows={2} value={f.specification ?? ''} onChange={set('specification')} className={inputCls} /></L></div>
        <L l="Unit" k="unit" f={f} set={set}><select value={f.unit} onChange={set('unit')} className={inputCls}>{UNITS.filter((u) => u.value !== 'item').map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}</select></L>
        <L l="Price ex VAT (£) - blank = to price" k="unit_price" f={f} set={set}><input type="number" inputMode="decimal" step="0.01" value={f.unit_price} onChange={set('unit_price')} className={inputCls} /></L>
        <L l="VAT rate (%)" k="vat_rate" f={f} set={set}><input type="number" inputMode="decimal" value={f.vat_rate} onChange={set('vat_rate')} className={inputCls} /></L>
        <L l="Minimum charge (£, optional)" k="min_charge" f={f} set={set}><input type="number" inputMode="decimal" step="0.01" value={f.min_charge} onChange={set('min_charge')} className={inputCls} /></L>
        <div className="sm:col-span-2"><L l="What's included" k="included" f={f} set={set}><textarea rows={2} value={f.included ?? ''} onChange={set('included')} className={inputCls} /></L></div>
        <div className="sm:col-span-2"><L l="What's not included" k="not_included" f={f} set={set}><textarea rows={2} value={f.not_included ?? ''} onChange={set('not_included')} className={inputCls} /></L></div>
        <L l="Guarantee" k="guarantee" f={f} set={set} />
        <L l="Cost price (£, admins only, never shown to surveyors or customers)" k="cost" f={f} set={set}><input type="number" inputMode="decimal" step="0.01" value={f.cost} onChange={set('cost')} className={inputCls} /></L>
        <div className="sm:col-span-2"><L l="Internal notes" k="notes" f={f} set={set} /></div>
        <label className="flex items-center gap-2 text-sm text-white/80"><input type="checkbox" checked={Boolean(f.active)} onChange={set('active')} className="h-4 w-4 accent-brand-yellow" />Active (can be added to quotes)</label>
      </div>
      <div className="mt-5 flex gap-3"><button onClick={onClose} disabled={saving} className={`${btnGhost} flex-1`}>Cancel</button><button onClick={save} disabled={saving} className="flex-1 rounded-xl bg-brand-yellow py-2.5 text-sm font-bold text-brand-black disabled:opacity-60">{saving ? 'Saving…' : 'Save'}</button></div>
    </Modal>
  )
}

function Categories({ cats, onClose, onError }) {
  const [rows, setRows] = useState(cats)
  const [name, setName] = useState('')
  const save = async (c, patch) => { const { error } = await supabase.from('price_categories').update(patch).eq('slug', c.slug); if (error) onError(error.message); setRows((p) => p.map((r) => (r.slug === c.slug ? { ...r, ...patch } : r))) }
  const add = async () => { const slug = slugify(name); if (!slug) return; const { error } = await supabase.from('price_categories').insert({ slug, name: name.trim(), sort: (rows.at(-1)?.sort || 0) + 10 }); if (error) return onError(error.message); setRows([...rows, { slug, name: name.trim(), sort: (rows.at(-1)?.sort || 0) + 10, active: true }]); setName('') }
  return (
    <Modal title="Categories" onClose={onClose}>
      <div className="space-y-2">
        {rows.map((c) => (
          <div key={c.slug} className="flex items-center gap-2">
            <input value={c.name} onChange={(e) => setRows((p) => p.map((r) => (r.slug === c.slug ? { ...r, name: e.target.value } : r)))} onBlur={(e) => save(c, { name: e.target.value })} className={inputCls} />
            <input type="number" value={c.sort} onChange={(e) => setRows((p) => p.map((r) => (r.slug === c.slug ? { ...r, sort: Number(e.target.value) } : r)))} onBlur={(e) => save(c, { sort: Number(e.target.value) })} className={`${inputCls} w-20`} title="Order" />
            <button onClick={() => save(c, { active: !c.active })} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${c.active ? 'border border-white/15 text-white/70' : 'border border-status-approved/40 text-status-approved'}`}>{c.active ? 'Hide' : 'Show'}</button>
          </div>
        ))}
        <div className="flex gap-2 pt-2"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category" className={inputCls} /><button onClick={add} className="shrink-0 rounded-xl bg-brand-yellow px-4 text-sm font-bold text-brand-black">Add</button></div>
      </div>
    </Modal>
  )
}

function History({ rows, items, people, onClose }) {
  const name = (id) => items.find((i) => i.id === id)?.description || 'deleted item'
  const diff = (r) => {
    if (r.table_name === 'price_item_costs') return r.op === 'DELETE' ? 'cost price removed' : `cost price ${r.before?.cost != null ? `${gbp(r.before.cost)} → ` : ''}${gbp(r.after?.cost)}`
    if (r.op === 'INSERT') return `added at ${r.after?.unit_price == null ? 'no price' : gbp(r.after.unit_price)}`
    if (r.op === 'DELETE') return 'deleted'
    const ch = []
    for (const k of ['unit_price', 'min_charge', 'vat_rate', 'active', 'description', 'unit', 'category', 'guarantee']) if (String(r.before?.[k] ?? '') !== String(r.after?.[k] ?? '')) ch.push(`${k.replace('_', ' ')}: ${fmt(r.before?.[k], k)} → ${fmt(r.after?.[k], k)}`)
    return ch.join('; ') || 'details edited'
  }
  const fmt = (v, k) => (v == null || v === '' ? '–' : ['unit_price', 'min_charge'].includes(k) ? gbp(v) : String(v))
  return (
    <Modal title="Price changes" onClose={onClose} wide>
      <div className="max-h-[60vh] overflow-y-auto">
        <table className="w-full text-left text-sm"><tbody className="divide-y divide-white/5">
          {rows.length === 0 && <tr><td className="py-6 text-center text-white/50">No changes recorded yet.</td></tr>}
          {rows.map((r) => <tr key={r.id}><td className="py-2 pr-3 text-xs text-white/50 whitespace-nowrap">{new Date(r.changed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td className="py-2 pr-3 text-white/70 whitespace-nowrap">{people[r.changed_by] || 'System'}</td><td className="py-2 pr-3 font-semibold text-brand-white">{r.after?.description || r.before?.description || name(r.item_id)}</td><td className="py-2 text-white/70">{diff(r)}</td></tr>)}
        </tbody></table>
      </div>
    </Modal>
  )
}

const btnGhost = 'rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-brand-white hover:bg-white/5'
const Modal = ({ title, children, onClose, wide }) => (
  <div className="fixed inset-0 z-30 flex items-start justify-center overflow-y-auto bg-black/70 p-4 sm:items-center" onClick={onClose}>
    <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-md'} rounded-xl border border-white/15 bg-neutral-900 p-6`} onClick={(e) => e.stopPropagation()}>
      <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold text-brand-white">{title}</h2><button onClick={onClose} className="text-sm font-semibold text-white/50 hover:text-white">✕</button></div>
      {children}
    </div>
  </div>
)
const Pill = ({ active, onClick, children }) => <button onClick={onClick} className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${active ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70 hover:bg-white/15'}`}>{children}</button>
const Th = ({ children, className = '' }) => <th className={`px-4 py-3 font-semibold ${className}`}>{children}</th>
const Td = ({ children, className = '' }) => <td className={`px-4 py-3 align-top ${className}`}>{children}</td>
