import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { cachePriceList, cachedPriceList, sheetPrice, gbpInc, unitShort } from '../../lib/pricelist'
import { generatePriceSheetPdf } from '../../lib/pdf/priceSheetPdf'

const STAFF = ['admin', 'owner', 'manager']

// The price sheet on the phone, laid out like the paper. Saved on the phone so
// it opens with no signal. Office logins also see the lowest prices.
export default function Prices() {
  const { role } = useAuth()
  const staff = STAFF.includes(role)
  const [items, setItems] = useState(null)
  const [cats, setCats] = useState([])
  const [costs, setCosts] = useState({})
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    (async () => {
      try {
        const [{ data: its, error }, { data: cs }] = await Promise.all([
          supabase.from('pricing_templates').select('*').eq('active', true).order('sort').order('description'),
          supabase.from('price_categories').select('*').eq('active', true).order('sort'),
        ])
        if (error) throw error
        setItems(its || []); setCats(cs || [])
        const c = cachedPriceList(); cachePriceList({ ...(c || {}), items: its || [], cats: cs || [] })
        const { data: fl } = await supabase.from('price_floors').select('*'); setCosts(Object.fromEntries((fl || []).map((x) => [x.item_id, x])))
      } catch {
        const c = cachedPriceList()
        if (c) { setItems(c.items); setCats(c.cats); setOffline(true) } else setItems([])
      }
    })()
  }, [staff])
  const shown = useMemo(() => (items || []).filter((i) => (cat === 'all' || i.category === cat) && (!q || `${i.description} ${i.sheet_note || ''}`.toLowerCase().includes(q.toLowerCase()))), [items, cat, q])
  const print = (internal) => { const doc = generatePriceSheetPdf({ items: items || [], categories: cats, costs, internal }); window.open(URL.createObjectURL(doc.output('blob')), '_blank') }
  if (!items) return <div className="p-6 text-center text-white/50">Loading the price sheet…</div>
  return (
    <div className="mx-auto max-w-md px-4 pb-8 pt-4 text-brand-white">
      <div className="mb-3 flex items-end justify-between">
        <div><h1 className="text-2xl font-extrabold">Price sheet</h1><p className="text-xs text-white/50">Every price includes VAT. It is the price you say to the customer.{offline ? ' Saved copy, no signal.' : ''}</p></div>
        <button onClick={() => print(false)} className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold">PDF</button>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" inputMode="search" className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base outline-none focus:border-brand-yellow" />
      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
        <Chip active={cat === 'all'} onClick={() => setCat('all')}>All</Chip>
        {cats.map((c) => <Chip key={c.slug} active={cat === c.slug} onClick={() => setCat(c.slug)}>{c.name.replace(/^\d+\.\s*/, '')}</Chip>)}
      </div>
      <div className="mt-3 space-y-5">
        {cats.filter((c) => shown.some((i) => i.category === c.slug)).map((c) => (
          <section key={c.slug}>
            <h2 className="mb-1 rounded-md bg-brand-black px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider text-brand-white">{c.name}</h2>
            <div className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10 bg-white/5">
              {shown.filter((i) => i.category === c.slug).map((it) => {
                const sp = sheetPrice(it); const fl = costs[it.id]
                return (
                  <div key={it.id} className="px-3 py-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1"><p className="text-sm font-semibold leading-snug">{it.description}</p>{it.sheet_note && <p className="text-[11px] text-white/45">{it.sheet_note}</p>}</div>
                      <div className="shrink-0 text-right">
                        <p className={`text-base font-extrabold ${it.unit_price == null ? 'text-white/60' : ''}`}>{it.unit_price == null ? sp.price : it.covers_qty != null || it.unit === 'fixed' ? sp.price : `${gbpInc(it.unit_price, it.vat_rate)} <span class="x"></span>`.replace(/ <span.*$/, '')}</p>
                        {it.unit_price != null && it.covers_qty == null && it.unit !== 'fixed' && <p className="text-[11px] text-white/50">per {unitShort(it.unit)}{it.min_charge ? ` · min ${gbpInc(it.min_charge, it.vat_rate)}` : ''}</p>}
                        {sp.covers && it.covers_qty != null && <p className="text-[11px] text-white/50">{sp.covers}</p>}
                        {sp.extra && <p className="text-[11px] text-brand-yellow/90">then {sp.extra}</p>}
                        {it.notes === 'No discount' && <p className="text-[10px] text-white/40">no discount</p>}
                        {fl && (fl.floor_price != null || fl.floor_extra != null) && <p className="mt-0.5 text-[10px] text-white/35">lowest {fl.floor_price != null ? gbpInc(fl.floor_price, it.vat_rate) : ''}{fl.floor_extra != null ? ` · ${gbpInc(fl.floor_extra, it.vat_rate)} extra` : ''}</p>}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      {<button onClick={() => print(true)} className="mt-6 w-full rounded-xl border border-white/20 py-3 text-sm font-semibold text-white/80">PDF with lowest prices (never show the customer)</button>}
    </div>
  )
}
const Chip = ({ active, onClick, children }) => <button onClick={onClick} className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold ${active ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{children}</button>
