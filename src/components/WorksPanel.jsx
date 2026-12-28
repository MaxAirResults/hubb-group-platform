import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore, updateWorks, addOrderMaterial, setMaterial, deleteMaterial } from '../data/store'
import { personById, ownersIn, crewFor, orderListFor, ORDER_STATUS, scopeValue, visitsFor, photosFor, worksEnd } from '../data/queries'
import { useAuth } from '../context/AuthContext'
import { boardStages } from '../lib/status'
import { fmtDay, fmtWhen, todayISO } from '../lib/dates'
import { formatGBP } from '../lib/money'
import { Card, Button, Pill, KV } from './ui'
import { Field, Select, TextInput } from './form'

const PC_APP = 'https://hubb-survey.vercel.app'

// The office's view of a works job: who owns it, when it runs, what is next,
// the scope, the materials to get, and the crew's day-by-day log.
export default function WorksPanel({ job, division, isAdmin, onBook }) {
  const s = useStore()
  const { profile } = useAuth()
  const stages = boardStages(division.slug)
  const owner = personById(s, job.owner_id)
  const crew = personById(s, job.assigned_to), mate = personById(s, job.helper_id)
  const [next, setNext] = useState(job.next_action || '')
  const [days, setDays] = useState(String(job.works_days || 1))
  const [start, setStart] = useState(job.scheduled_date || '')
  const terminal = ['paid', 'lost'].includes(job.status)
  const save = (patch) => updateWorks(job.id, patch, profile.id).catch((e) => window.alert(e.message))
  const end = worksEnd(job)
  return (
    <>
      <Card className="p-5 lg:col-span-3">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-white">The works</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {stages.map((st) => (
              <button key={st.key} disabled={terminal || !isAdmin} onClick={() => st.key !== job.status && save({ status: st.key })}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${job.status === st.key ? 'accent-bg border-transparent text-black' : 'border-white/15 text-white/55 hover:bg-white/5'}`}>{st.label}</button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Owner - who is driving it" hint="Gets the morning email for this job">
            <Select value={job.owner_id || ''} onChange={(e) => save({ owner_id: e.target.value === 'none' ? null : e.target.value })} placeholder="Nobody yet" disabled={!isAdmin}
              options={[{ value: 'none', label: 'Nobody' }, ...ownersIn(s, division.id).map((m) => ({ value: m.profile_id, label: `${m.person.full_name}${['admin', 'manager'].includes(m.role) ? ' · office' : ''}` })), ...(job.owner_id && !ownersIn(s, division.id).some((m) => m.profile_id === job.owner_id) && owner ? [{ value: job.owner_id, label: owner.full_name }] : [])]} />
          </Field>
          <Field label="Start">
            <TextInput type="date" value={start} onChange={(e) => setStart(e.target.value)} onBlur={() => start !== (job.scheduled_date || '') && save({ scheduled_date: start || null })} disabled={!isAdmin} />
          </Field>
          <Field label="Days on site" hint={job.scheduled_date ? `${fmtDay(job.scheduled_date)} to ${fmtDay(end)}` : ''}>
            <TextInput type="number" min="1" step="1" value={days} onChange={(e) => setDays(e.target.value)} onBlur={() => Number(days) !== job.works_days && save({ works_days: days })} disabled={!isAdmin} />
          </Field>
          <Field label="Crew">
            <div className="flex min-h-12 flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm">
              {crew ? <Link to={`/office/person/${crew.id}`} className="font-semibold text-white hover:underline">{crew.full_name}</Link> : <span className="text-amber-300">Nobody booked</span>}
              {mate && <span className="text-white/60">+ {mate.full_name}</span>}
              {isAdmin && !terminal && <button onClick={onBook} className="accent ml-auto text-xs font-semibold">{crew ? 'change' : 'book crew'}</button>}
            </div>
          </Field>
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-[1fr_auto_auto]">
          <Field label="Next action" hint="One line: the next thing that has to happen, and it is the owner's">
            <TextInput value={next} onChange={(e) => setNext(e.target.value)} onBlur={() => next !== (job.next_action || '') && save({ next_action: next })} placeholder="e.g. Order the membrane and confirm Tuesday with Mrs Smith" disabled={!isAdmin} />
          </Field>
          <KV label="Progress"><span className="text-lg font-extrabold tabular text-white">{job.percent_complete || 0}%</span></KV>
          <KV label="Works value ex VAT"><span className="text-lg font-extrabold tabular text-white">{formatGBP(job.works_value ?? scopeValue(job.scope))}</span></KV>
        </div>
        <p className="mt-3 text-[11px] text-white/35">
          {job.pc_job_id ? <>From the survey app{job.pc_quote_number ? `, quote ${job.pc_quote_number}` : ''} · <a href={`${PC_APP}/admin/job/${job.pc_job_id}`} target="_blank" rel="noreferrer" className="accent hover:underline">open there</a> for the survey, quote, deposit and balance invoices. Stage changes here show in its pipeline within the half hour.</> : 'Booked by hand - not linked to a survey-app job. Invoicing is done in the survey app or Xero.'}
        </p>
      </Card>

      <Scope job={job} isAdmin={isAdmin && !terminal} />
      <Materials job={job} division={division} isAdmin={isAdmin && !terminal} />
      <DayLog job={job} />
    </>
  )
}

function Scope({ job, isAdmin }) {
  const { profile } = useAuth()
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState({ description: '', spec: '', qty: '1', unit: 'item', unit_price: '' })
  const lines = job.scope || []
  const add = async () => {
    if (!f.description.trim()) return
    await updateWorks(job.id, { scope: [...lines, { description: f.description.trim(), spec: f.spec.trim(), qty: Number(f.qty) || 1, unit: f.unit || 'item', unit_price: Number(f.unit_price) || 0 }] }, profile.id).catch((e) => window.alert(e.message))
    setF({ description: '', spec: '', qty: '1', unit: 'item', unit_price: '' }); setAdding(false)
  }
  const remove = (i) => updateWorks(job.id, { scope: lines.filter((_, j) => j !== i) }, profile.id).catch((e) => window.alert(e.message))
  return (
    <Card className="p-5 lg:col-span-2">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-white">Scope of works <span className="ml-1 font-normal text-white/40">{lines.length} line{lines.length === 1 ? '' : 's'}</span></h3>
        {isAdmin && <Button size="sm" variant="ghost" onClick={() => setAdding((x) => !x)}>{adding ? 'Close' : '+ Add a line'}</Button>}
      </div>
      {lines.length ? (
        <table className="w-full text-sm">
          <thead><tr className="text-[11px] font-semibold uppercase tracking-wider text-white/35"><th className="py-1.5 text-left">Work</th><th className="py-1.5 text-right">Qty</th><th className="py-1.5 text-right">Price</th><th /></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="border-t border-white/5 align-top">
                <td className="py-2 pr-3 text-white/85">{l.description}{l.spec && <span className="block text-xs text-white/45">{l.spec}</span>}</td>
                <td className="py-2 text-right tabular text-white/70">{l.qty} {l.unit}</td>
                <td className="py-2 text-right tabular text-white/70">{l.unit_price ? formatGBP((Number(l.qty) || 0) * Number(l.unit_price)) : '-'}</td>
                <td className="py-2 pl-2 text-right">{isAdmin && <button onClick={() => remove(i)} className="text-white/30 hover:text-red-300" aria-label="Remove">✕</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-xs text-white/40">No scope yet. For a survey-app job it arrives with the accepted quote; for a hand-booked job add the lines here.</p>}
      {adding && (
        <div className="mt-3 grid gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
          <TextInput value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What" />
          <TextInput value={f.spec} onChange={(e) => setF({ ...f, spec: e.target.value })} placeholder="Spec (optional)" />
          <TextInput type="number" min="0" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} placeholder="Qty" />
          <TextInput type="number" min="0" step="0.01" value={f.unit_price} onChange={(e) => setF({ ...f, unit_price: e.target.value })} placeholder="£ each (optional)" />
          <Button size="sm" onClick={add}>Add</Button>
        </div>
      )}
    </Card>
  )
}

// What the office has to get for the job, with where each item is at.
function Materials({ job, division, isAdmin }) {
  const s = useStore()
  const { profile } = useAuth()
  const items = orderListFor(s, job.id)
  const bought = (s.materials || []).filter((m) => m.job_id === job.id && !m.status)
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState({ description: '', qty: '1', supplier: '', unit_cost: '', needed_by: job.scheduled_date || '' })
  const add = async () => {
    if (!f.description.trim()) return
    await addOrderMaterial(job.id, { ...f, description: f.description.trim() }, profile.id).catch((e) => window.alert(e.message))
    setF({ description: '', qty: '1', supplier: '', unit_cost: '', needed_by: job.scheduled_date || '' }); setAdding(false)
  }
  const copy = () => {
    const text = `${job.customer_name}, ${job.postcode}${job.scheduled_date ? ` - starts ${fmtDay(job.scheduled_date)}` : ''}\n${items.filter((m) => m.status !== 'on_site').map((m) => `- ${m.qty} x ${m.description}${m.supplier ? ` (${m.supplier})` : ''}`).join('\n')}`
    navigator.clipboard?.writeText(text).then(() => window.alert('Copied')).catch(() => window.prompt('Copy this', text))
  }
  const outstanding = items.filter((m) => m.status !== 'on_site').length
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-white">Materials {outstanding > 0 ? <Pill tone="amber">{outstanding} to get</Pill> : items.length ? <Pill tone="green">all on site</Pill> : null}</h3>
        <div className="flex gap-1">
          {items.length > 0 && <Button size="sm" variant="ghost" onClick={copy} title="Copy the list for a supplier or WhatsApp">Copy</Button>}
          {isAdmin && <Button size="sm" variant="ghost" onClick={() => setAdding((x) => !x)}>{adding ? 'Close' : '+ Add'}</Button>}
        </div>
      </div>
      {items.length ? (
        <ul className="space-y-2">
          {items.map((m) => <MaterialRow key={m.id} m={m} isAdmin={isAdmin} />)}
        </ul>
      ) : <p className="text-xs text-white/40">Nothing to order listed. The surveyor's estimate lands here from the survey app; add anything else.</p>}
      {adding && (
        <div className="mt-3 space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <TextInput value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What - e.g. 20m² Delta membrane" autoFocus />
          <div className="grid grid-cols-2 gap-2">
            <TextInput type="number" min="1" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} placeholder="Qty" />
            <TextInput value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} placeholder="Supplier" />
            <TextInput type="number" min="0" step="0.01" value={f.unit_cost} onChange={(e) => setF({ ...f, unit_cost: e.target.value })} placeholder="£ each (optional)" />
            <TextInput type="date" value={f.needed_by} onChange={(e) => setF({ ...f, needed_by: e.target.value })} title="Needed by" />
          </div>
          <Button size="sm" className="w-full" onClick={add}>Add to the list</Button>
        </div>
      )}
      {bought.length > 0 && (
        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Bought by the crew</p>
          <ul className="mt-1 space-y-1 text-xs text-white/60">{bought.map((m) => <li key={m.id} className="flex justify-between"><span>{m.qty} x {m.description} <span className="text-white/35">· {personById(s, m.paid_by || m.profile_id)?.full_name?.split(' ')[0]}</span></span><span className="tabular">{formatGBP(m.qty * m.unit_cost)}</span></li>)}</ul>
        </div>
      )}
    </Card>
  )
}

export function MaterialRow({ m, isAdmin, showJob }) {
  const s = useStore()
  const { profile } = useAuth()
  const job = showJob ? s.jobs.find((j) => j.id === m.job_id) : null
  const tone = ORDER_STATUS.find(([k]) => k === m.status)?.[2] || 'grey'
  const late = m.needed_by && m.needed_by < todayISO() && m.status !== 'on_site'
  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-white/85">{m.qty} × {m.description}{m.supplier && <span className="text-white/40"> · {m.supplier}</span>}</p>
          <p className={`text-[11px] ${late ? 'text-red-300' : 'text-white/35'}`}>
            {job && <Link to={`/office/job/${job.id}`} className="hover:underline">{job.customer_name}, {job.postcode}</Link>}{job && ' · '}
            {m.needed_by ? `needed ${fmtDay(m.needed_by)}${late ? ' - late' : ''}` : 'no date'}{m.ordered_at ? ` · ordered ${fmtWhen(m.ordered_at).toLowerCase()}` : ''}{m.unit_cost ? ` · ${formatGBP(m.qty * m.unit_cost)}` : ''}
          </p>
        </div>
        <Pill tone={tone}>{ORDER_STATUS.find(([k]) => k === m.status)?.[1] || m.status}</Pill>
      </div>
      {isAdmin && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {ORDER_STATUS.map(([k, l]) => (
            <button key={k} onClick={() => k !== m.status && setMaterial(m.id, { status: k }, profile.id).catch((e) => window.alert(e.message))}
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${m.status === k ? 'accent-bg text-black' : 'bg-white/10 text-white/50 hover:bg-white/15'}`}>{l}</button>
          ))}
          <button onClick={() => window.confirm(`Remove ${m.description} from the list?`) && deleteMaterial(m.id)} className="ml-auto text-[11px] text-white/30 hover:text-red-300">remove</button>
        </div>
      )}
    </li>
  )
}

// The crew's daily log: what they did, how far along, photos.
function DayLog({ job }) {
  const s = useStore()
  const visits = visitsFor(s, job.id)
  const photos = photosFor(s, job.id).filter((p) => p.step === 'works')
  if (!visits.length) return null
  return (
    <Card className="p-5 lg:col-span-3">
      <h3 className="mb-3 text-sm font-bold text-white">Day by day <span className="ml-1 font-normal text-white/40">{visits.length} logged</span></h3>
      <ul className="divide-y divide-white/5">
        {visits.map((v) => {
          const ph = photos.filter((p) => p.visit_id === v.id)
          return (
            <li key={v.id} className="py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-white">Day {v.day_no} · {fmtDay(v.date)} <span className="font-normal text-white/45">· {personById(s, v.profile_id)?.full_name}{v.helper_id ? ` + ${personById(s, v.helper_id)?.full_name}` : ''} · {v.hours} hr</span></p>
                <Pill tone={v.percent_complete >= 100 ? 'green' : 'accent'}>{v.percent_complete ?? 0}%</Pill>
              </div>
              {v.summary && <p className="mt-1 text-sm text-white/70">{v.summary}</p>}
              {v.office_notes && <p className="mt-1 text-xs text-amber-200/80">For the office: {v.office_notes}</p>}
              {ph.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{ph.map((p) => <a key={p.id} href={p.data} target="_blank" rel="noreferrer"><img src={p.data} alt="" className="h-20 w-20 rounded-lg object-cover" /></a>)}</div>}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
