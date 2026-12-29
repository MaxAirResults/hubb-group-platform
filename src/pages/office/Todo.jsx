import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiCall } from '../../lib/api'
import { useDivision } from '../../context/DivisionContext'
import { PageHeader } from '../../components/ui'

const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 }).format(n || 0)
const GROUPS = [['overdue', 'Overdue'], ['today', 'Today'], ['soon', 'Coming up'], ['info', 'Keep an eye on'], ['snoozed', 'Snoozed']]
const KIND_LABEL = { quote_chase: 'Quote', quote_expired: 'Quote', quote_approve: 'Approval', quote_send: 'Quote', quote_needed: 'Quote', followup: 'Follow-up', fee_request: 'Survey fee', fee_chase: 'Survey fee', payment_chase: 'Payment', balance_raise: 'Invoice', inv_unsent: 'Invoice', works_book: 'Works', works_notstarted: 'Works', works_nolog: 'Works', works_missing: 'Works', order_call: 'Call', survey_overdue: 'Survey', survey_unassigned: 'Survey', leak_close: 'Close off', msg_failed: 'Message' }
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '')
const wa = (phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '').replace(/^0/, '44')}`

// Everything that needs a human, across both divisions, worked out from the data.
// Nothing to file: an item disappears when the thing is dealt with.
export default function Todo() {
  const { division, divisionId, isAll } = useDivision()
  const [items, setItems] = useState(null)
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState('all')
  const load = useCallback(async () => {
    try { const r = await apiCall(`/api/pc/todo${isAll ? '' : `?division_id=${divisionId}`}`, { method: 'GET' }); setItems(r.items || []); setErr('') } catch (e) { setErr(e.message) }
  }, [divisionId, isAll])
  useEffect(() => { setItems(null); load() }, [load])
  const act = async (it, action, days) => {
    setItems((p) => p.filter((x) => x.id !== it.id))
    try { await apiCall('/api/pc/todo', { method: 'POST', body: { id: it.id, action, days, division_id: it.division_id } }); if (action !== 'done') load() } catch (e) { setErr(e.message); load() }
  }
  const sections = useMemo(() => [...new Set((items || []).map((i) => i.section).filter(Boolean))], [items])
  const shown = (items || []).filter((i) => filter === 'all' || i.section === filter)
  const live = shown.filter((i) => i.severity !== 'snoozed')
  const value = live.reduce((t, i) => t + (i.value || 0), 0)

  return (
    <>
      <PageHeader title="To do" subtitle={items ? `${live.length} thing${live.length === 1 ? '' : 's'} need${live.length === 1 ? 's' : ''} someone${value ? ` · ${gbp(value)} riding on them` : ''}${isAll ? ' across the group' : ` in ${division?.name}`}` : 'Working it out…'} />
      {sections.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Pill active={filter === 'all'} onClick={() => setFilter('all')}>All</Pill>
          {sections.map((s) => <Pill key={s} active={filter === s} onClick={() => setFilter(s)}>{s} <span className="opacity-60">{(items || []).filter((i) => i.section === s && i.severity !== 'snoozed').length}</span></Pill>)}
        </div>
      )}
      {err && <p className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">{err}</p>}
      {items && !live.length && !shown.length && <div className="rounded-xl border border-white/10 bg-white/5 p-10 text-center text-white/60">Nothing needs anyone right now.</div>}
      {GROUPS.map(([key, label]) => {
        const rows = shown.filter((i) => i.severity === key)
        if (!rows.length) return null
        return (
          <section key={key} className="mb-6">
            <h2 className={`mb-2 text-xs font-bold uppercase tracking-wider ${key === 'overdue' ? 'text-red-300' : key === 'today' ? 'accent' : 'text-white/40'}`}>{label} <span className="opacity-60">{rows.length}</span></h2>
            <div className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10 bg-white/5">
              {rows.map((it) => (
                <div key={it.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                  <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${key === 'overdue' ? 'bg-red-400' : key === 'today' ? 'accent-bg' : key === 'soon' ? 'bg-amber-400' : 'bg-white/30'}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white"><Link to={it.to} className="hover:underline">{it.title}</Link></p>
                    <p className="text-xs text-white/60">{it.customer}{it.postcode ? `, ${it.postcode}` : ''}{it.detail ? ` · ${it.detail}` : ''}</p>
                    <p className="mt-0.5 text-[11px] text-white/40">
                      <span className="mr-2 rounded bg-white/10 px-1.5 py-0.5 font-semibold text-white/60">{KIND_LABEL[it.kind] || it.kind}</span>
                      {it.section && isAll ? `${it.section} · ` : ''}{it.owner ? `${it.owner} · ` : ''}{it.due ? (key === 'snoozed' ? `snoozed to ${fmt(it.snoozed_until)}` : `due ${fmt(it.due)}`) : ''}{it.age_days != null ? ` · ${it.age_days}d` : ''}
                    </p>
                  </div>
                  {it.value ? <span className="text-sm font-extrabold tabular text-white">{gbp(it.value)}</span> : null}
                  <div className="flex shrink-0 items-center gap-1">
                    {it.phone && <a href={`tel:${it.phone}`} className={btn} title="Call">Call</a>}
                    {it.phone && <a href={wa(it.phone)} target="_blank" rel="noreferrer" className={btn} title="WhatsApp">WhatsApp</a>}
                    <Link to={it.to} className={btn}>Open</Link>
                    {key === 'snoozed'
                      ? <button onClick={() => act(it, 'undo')} className={btn}>Unsnooze</button>
                      : <>
                          <button onClick={() => act(it, 'snooze', 1)} className={btn} title="Snooze a day">1d</button>
                          <button onClick={() => act(it, 'snooze', 3)} className={btn} title="Snooze three days">3d</button>
                          <button onClick={() => act(it, 'done')} className={`${btn} accent-bg text-black`} title="Done, or not needed">Done</button>
                        </>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </>
  )
}
const btn = 'rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10'
const Pill = ({ active, onClick, children }) => <button onClick={onClick} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${active ? 'accent-bg text-black' : 'bg-white/10 text-white/70 hover:bg-white/15'}`}>{children}</button>
