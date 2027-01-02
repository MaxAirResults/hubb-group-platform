import { useDraft, freshDraft, clearDraft } from '../../../lib/useDraft'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useStore, submitSheet } from '../../../data/store'
import { jobById, divisionById, reportFor, ratesIn, openEntryFor, computePay, photosFor, materialsFor, visitsFor, invoiceOfVisit, personById, fieldStaffIn } from '../../../data/queries'
import { useAuth } from '../../../context/AuthContext'
import { Field, TextInput, NumberInput, TextArea, OptionGrid, Select, TimeInput } from '../../../components/form'
import { Card, Button, Empty } from '../../../components/ui'
import PhotoPicker from '../../../components/PhotoPicker'
import Dictate from '../../../components/Dictate'
import { formatGBP } from '../../../lib/money'
import { nowHHMM, hoursBetween, todayISO, addDays, fmtDay } from '../../../lib/dates'

// The job sheet for one day on site, laid out like the invoice it becomes:
// one list of lines (rate 1 hours, rate 2 hours, tracer gas, materials, the
// second engineer's hours), each with a quantity and a price, adding up to
// what the customer is charged. Submitting it writes the day's pay and raises
// the day's invoice (unless the office agreed one invoice at the end). The
// engineer says whether the job is finished or requests a return visit;
// finishing needs the report filed, a return day does not.

// line kinds: r1/r2 = my hours at rate 1/2, h1/h2 = the second engineer's, gas = tracer gas bottles, mat = a material
const KINDS = ['r1', 'r2', 'gas', 'mat', 'h1', 'h2']
const n = (x) => Number(x) || 0
const qtyOf = (lines, kind) => lines.filter((l) => l.kind === kind).reduce((t, l) => t + n(l.qty), 0)

export default function JobSheet() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const preset = params.get('end') === 'finish' ? 'yes' : params.get('end') === 'continue' ? 'no' : ''
  const s = useStore()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const job = jobById(s, id)
  const report = reportFor(s, id)
  const clock = openEntryFor(s, id, profile.id)
  const today = todayISO()
  const visits = visitsFor(s, id)
  // a past day opened from the job page, else today's sheet (if one was filed and the engineer has not clocked on again)
  const wanted = params.get('visit') ? visits.find((v) => v.id === params.get('visit') && v.profile_id === profile.id) : null
  const editing = wanted || (!clock && visits.find((v) => v.date === today && v.profile_id === profile.id)) || null
  const dayNo = editing ? editing.day_no : visits.length + 1
  const previous = visits.filter((v) => v.id !== editing?.id)

  const division = divisionById(s, job?.division_id)
  const rates = ratesIn(s, job?.division_id)
  const markup = division?.settings.materials_markup_pct ?? 0
  const standard = rates.find((r) => r.description.includes('hourly'))?.unit_price ?? 0
  const oohRate = rates.find((r) => r.description.includes('Out-of-hours'))?.unit_price ?? standard
  const gas = rates.find((r) => r.description.includes('Tracer'))?.unit_price ?? 0

  const draft = freshDraft(`job-sheet.${id}.${editing?.id || 'new'}`)
  const [f, setF] = useState(() => {
    if (draft) return draft
    const startHours = editing ? editing.hours : clock ? Math.max(0.5, hoursBetween(clock.start, nowHHMM())) : ''
    const bottles = editing ? (editing.tracer_bottles || (editing.tracer_gas ? 1 : 0)) : dayNo === 1 && (report?.methods || []).includes('tracer_gas') ? 1 : 0
    const helper_id = editing ? (editing.helper_id || '') : (job?.helper_id || '')
    const lines = [
      { kind: 'r1', qty: startHours, price: standard },
      ...(editing?.ooh_hours > 0 ? [{ kind: 'r2', qty: editing.ooh_hours, price: oohRate }] : []),
      ...(helper_id && editing ? [{ kind: 'h1', qty: editing.helper_hours, price: standard }, ...(editing.helper_ooh_hours > 0 ? [{ kind: 'h2', qty: editing.helper_ooh_hours, price: oohRate }] : [])] : []),
      ...(bottles > 0 ? [{ kind: 'gas', qty: bottles, price: editing?.tracer_price ?? gas }] : []),
      ...(editing ? materialsFor(s, id).filter((m) => m.visit_id === editing.id).map((m) => ({ kind: 'mat', description: m.description, supplier: m.supplier, qty: m.qty, price: m.unit_cost, paid_by: editing.helper_id && m.paid_by === editing.helper_id ? 'helper' : 'me' })) : []),
    ]
    return {
      arrived_at: editing?.arrived_at || clock?.start || (dayNo === 1 ? report?.arrived_at : '') || '',
      left_at: editing?.left_at || nowHHMM(),
      lines, helper_id, helper_other: '',
      split_gas: editing ? Number(editing.helper_gas_pct) > 0 : false,
      summary: editing?.summary || '',
      receipts: editing ? photosFor(s, id).filter((p) => p.step === 'receipts' && p.visit_id === editing.id) : [],
      office_notes: editing?.office_notes || '',
      complete: editing ? (editing.continues ? 'no' : 'yes') : preset === 'yes' && !(report?.submitted_at && (report?.remedial_required || '').trim()) ? '' : preset,
      next_date: editing?.next_date || addDays(today, 1),
      next_time: editing?.next_time || job?.scheduled_time || '',
    }
  })
  useDraft(`job-sheet.${id}.${editing?.id || 'new'}`, f)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? v.target.value : v }))
  // Change either time and the first rate 1 line follows (still editable afterwards).
  const setTime = (k) => (e) => setF((x) => {
    const next = { ...x, [k]: e.target.value }
    const h = hoursBetween(next.arrived_at, next.left_at)
    const i = next.lines.findIndex((l) => l.kind === 'r1')
    return h > 0 && i >= 0 ? { ...next, lines: next.lines.map((l, j) => (j === i ? { ...l, qty: h } : l)) } : next
  })
  const setLine = (i, patch) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }))
  const removeLine = (i) => setF((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))
  const addLine = (kind) => setF((x) => {
    const myR1 = qtyOf(x.lines, 'r1'), myR2 = qtyOf(x.lines, 'r2')
    const line = { r1: { kind: 'r1', qty: '', price: standard }, r2: { kind: 'r2', qty: '', price: oohRate }, gas: { kind: 'gas', qty: 1, price: gas },
      mat: { kind: 'mat', description: '', supplier: '', qty: 1, price: '', paid_by: 'me' }, h1: { kind: 'h1', qty: myR1 || '', price: standard }, h2: { kind: 'h2', qty: myR2 || '', price: oohRate } }[kind]
    return line ? { ...x, lines: [...x.lines, line] } : x
  })
  // Picking a second engineer adds their hours (same as mine to start with); dropping them takes their lines off.
  const pickHelper = (e) => {
    const other = e.target.value === 'other'
    const helper_id = e.target.value === 'none' || other ? '' : e.target.value
    setF((x) => {
      if (other) return { ...x, helper_id: '', helper_other: x.helper_other || ' ', lines: x.lines.filter((l) => !['h1', 'h2'].includes(l.kind)).map((l) => (l.kind === 'mat' ? { ...l, paid_by: 'me' } : l)), split_gas: false }
      const lines = x.lines.filter((l) => !['h1', 'h2'].includes(l.kind)).map((l) => (l.kind === 'mat' && !helper_id ? { ...l, paid_by: 'me' } : l))
      if (helper_id) { lines.push({ kind: 'h1', qty: qtyOf(lines, 'r1') || '', price: standard }); if (qtyOf(lines, 'r2') > 0) lines.push({ kind: 'h2', qty: qtyOf(lines, 'r2'), price: oohRate }) }
      return { ...x, helper_id, helper_other: '', lines, split_gas: helper_id ? x.split_gas : false }
    })
  }

  const stdHours = qtyOf(f.lines, 'r1'), oohHours = qtyOf(f.lines, 'r2'), totalHours = stdHours + oohHours
  const helperHours = f.helper_id ? qtyOf(f.lines, 'h1') : 0, helperOoh = f.helper_id ? qtyOf(f.lines, 'h2') : 0
  const bottles = Math.max(0, Math.round(qtyOf(f.lines, 'gas')))
  const gasLine = f.lines.find((l) => l.kind === 'gas')
  const gasEach = gasLine && gasLine.price !== '' && gasLine.price != null ? n(gasLine.price) : gas
  const mats = f.lines.filter((l) => l.kind === 'mat')
  const sellOf = (qty, cost) => n(qty) * Math.round(n(cost) * (1 + markup / 100) * 100) / 100
  const lineTotal = (l) => (l.kind === 'mat' ? sellOf(l.qty, l.price) : n(l.qty) * n(l.price))
  const splitGas = Boolean(f.helper_id) && bottles > 0 && f.split_gas
  const myMatsCost = useMemo(() => mats.filter((m) => !(f.helper_id && m.paid_by === 'helper')).reduce((t, m) => t + n(m.qty) * n(m.price), 0), [mats, f.helper_id])
  const myPay = division ? computePay(division, { hours: stdHours, hourly: standard, ooh_hours: oohHours, ooh_hourly: oohRate, gas: bottles * gasEach * (splitGas ? 0.5 : 1), materials_cost: myMatsCost }) : null

  if (!job) return <div className="p-6"><Card><Empty>Job not found. <Link to="/field" className="accent">Back</Link></Empty></Card></div>
  const back = `/field/job/${job.id}`
  const daily = job.invoice_each_day !== false
  const complete = f.complete === 'yes'
  const continuing = f.complete === 'no'
  const reportFiled = Boolean(report?.submitted_at)
  const remedialDone = Boolean((report?.remedial_required || '').trim())
  const paid = invoiceOfVisit(s, editing)?.status === 'paid'
  const needReport = complete && !(reportFiled && remedialDone)
  const ok = !paid && totalHours > 0 && f.summary.trim() && f.complete && (continuing ? Boolean(f.next_date) : !needReport) && (!f.helper_id || helperHours + helperOoh > 0)
  const helper = f.helper_id ? personById(s, f.helper_id) : null
  const helperFirst = helper?.full_name?.split(' ')[0] || 'them'
  // Only this team's engineers. Anyone else (a labourer, a surveyor helping out) is 'Other': the office adds their day.
  const crew = fieldStaffIn(s, job.division_id).filter((m) => m.profile_id !== profile.id && m.role === 'engineer' && m.person?.active !== false)
  const otherOn = !f.helper_id && Boolean(f.helper_other)

  // what each line is called on the sheet and the invoice
  const kindLabel = { r1: 'Rate 1 hours - standard', r2: 'Rate 2 hours - out of hours', gas: 'Tracer gas', mat: 'Material', h1: `${helperFirst} - rate 1 hours`, h2: `${helperFirst} - rate 2 hours` }
  const unitOf = { r1: 'hr', r2: 'hr', h1: 'hr', h2: 'hr', gas: 'bottle', mat: 'each' }
  const addOptions = [
    { value: 'r1', label: 'Rate 1 - standard hours' }, { value: 'r2', label: 'Rate 2 - out of hours' }, { value: 'gas', label: 'Tracer gas' }, { value: 'mat', label: 'Material' },
    ...(f.helper_id ? [{ value: 'h1', label: `${helperFirst} - rate 1 hours` }, { value: 'h2', label: `${helperFirst} - rate 2 hours` }] : []),
  ]

  // What goes on the customer's invoice today. With a single invoice at the
  // end, the previous days are added in on the last day.
  const daySub = f.lines.reduce((t, l) => t + lineTotal(l), 0)
  const prevLines = !daily && complete ? previous.map((v) => {
    const vm = materialsFor(s, id).filter((m) => m.visit_id === v.id).reduce((t, m) => t + sellOf(m.qty, m.unit_cost), 0)
    const vb = Number(v.tracer_bottles) || (v.tracer_gas ? 1 : 0)
    const labour = (v.hours + (v.helper_id ? Number(v.helper_hours) || 0 : 0)) * standard + ((Number(v.ooh_hours) || 0) + (v.helper_id ? Number(v.helper_ooh_hours) || 0 : 0)) * oohRate
    return { label: `Day ${v.day_no} - ${fmtDay(v.date)}`, v: labour + vb * (v.tracer_price ?? gas) + vm }
  }) : []
  const custSub = prevLines.reduce((a, l) => a + l.v, 0) + daySub
  const custVat = custSub * ((division?.vat_rate ?? 20) / 100)
  const invoicesToday = daily || complete

  // Billing check: the engineer owns getting every chargeable line on the sheet.
  // Gas used on the report with no gas line, or time after 5pm with no out-of-hours line, needs a deliberate yes.
  const [confirmSkip, setConfirmSkip] = useState(null)
  const billingGaps = () => {
    const gaps = []
    const usedGas = dayNo === 1 ? (report?.methods || []).includes('tracer_gas') : false
    if (usedGas && !(bottles > 0)) gaps.push({ key: 'gas', text: 'The report says tracer gas was used, but there is no tracer gas line on this sheet.', add: () => setF((x) => ({ ...x, lines: [...x.lines, { kind: 'gas', qty: 1, price: gas }] })) })
    const leftMin = f.left_at ? Number(f.left_at.slice(0, 2)) * 60 + Number(f.left_at.slice(3, 5)) : 0
    if (leftMin > 17 * 60 && !(oohHours > 0)) {
      const after = Math.round(((leftMin - 17 * 60) / 60) * 2) / 2
      gaps.push({ key: 'ooh', text: `You left at ${f.left_at}. Time after 5pm is out of hours (rate 2), but there is no out-of-hours line.`, add: () => setF((x) => ({ ...x, lines: [...x.lines, { kind: 'r2', qty: Math.max(0.5, after), price: oohRate }] })) })
    }
    return gaps
  }
  const submit = async () => {
    const gaps = billingGaps()
    if (gaps.length && !confirmSkip) { setConfirmSkip(gaps); return }
    setBusy(true); setError('')
    try {
      const skipped = confirmSkip ? confirmSkip.map((g) => g.key === 'gas' ? 'tracer gas' : 'out-of-hours').join(' and ') : ''
      await submitSheet(job.id, {
        ...f, visit_id: editing?.id || null,
        office_notes: [f.office_notes, otherOn && f.helper_other.trim() ? `Also on site: ${f.helper_other.trim()} (not on the team list) - office to add their day.` : null, skipped ? `Engineer confirmed no ${skipped} charge on this sheet.` : null].filter(Boolean).join(' '), complete, hours: stdHours, ooh_hours: oohHours,
        tracer_bottles: bottles, tracer_price: gasLine ? gasLine.price : '',
        helper_hours: helperHours, helper_ooh_hours: helperOoh,
        materials: mats.map((m) => ({ description: m.description, supplier: m.supplier, qty: m.qty, unit_cost: m.price, paid_by: m.paid_by })),
      }, profile.id)
      clearDraft(`job-sheet.${id}.${editing?.id || 'new'}`)
      navigate(back)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="flex min-h-full flex-col bg-neutral-950">
      <header className="sticky top-0 z-10 border-b border-white/10 bg-black px-4 pb-3" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}>
        <div className="flex items-center justify-between gap-3">
          <button onClick={() => navigate(back)} className="text-sm text-white/50">✕ Close</button>
          <div className="min-w-0 text-center">
            <p className="truncate text-sm font-bold text-white">Day {dayNo}{editing && editing.date !== today ? ` - ${fmtDay(editing.date)}` : ''}{complete ? ' - finishing the job' : continuing ? ' - return visit' : ' - job sheet'}</p>
            <p className="truncate text-[11px] text-white/40">{job.customer_name} · {job.postcode}</p>
          </div>
          <span className="w-12" />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-5 pb-36">
        {paid && <Card className="mb-5 border-emerald-500/25 bg-emerald-500/5 p-3 text-sm text-emerald-200">This day has been paid, so the sheet is locked. Ask the office if something needs changing.</Card>}
        {previous.length > 0 && (
          <Card className="mb-5 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Previous days</p>
            <ul className="mt-1.5 space-y-1 text-sm">
              {previous.map((v) => <li key={v.id} className="flex justify-between text-white/60"><span>Day {v.day_no} · {fmtDay(v.date)}</span><span className="tabular">{v.hours + (Number(v.ooh_hours) || 0)} hr{(v.tracer_bottles || v.tracer_gas) ? ' · gas' : ''}</span></li>)}
            </ul>
          </Card>
        )}

        {/* 1. who was there and when */}
        <div className="grid grid-cols-2 gap-3 *:min-w-0 *:overflow-hidden">
          <Field label="Arrived"><TimeInput value={f.arrived_at} onChange={setTime('arrived_at')} /></Field>
          <Field label="Left"><TimeInput value={f.left_at} onChange={setTime('left_at')} /></Field>
        </div>
        <Field label="On site today" hint={f.helper_id ? '' : 'Pick a second engineer if someone was with you - their hours go on this sheet too'}>
          <div className="grid grid-cols-[1fr_1fr] gap-2 *:min-w-0">
            <div className="flex min-h-12 items-center rounded-xl border border-white/10 bg-white/[0.03] px-4 text-base font-semibold text-white/80">{profile.full_name.split(' ')[0]} <span className="ml-1 text-xs font-normal text-white/40">lead</span></div>
            <Select value={f.helper_id || (otherOn ? 'other' : '')} onChange={pickHelper} options={[{ value: 'none', label: 'Nobody else' }, ...crew.map((m) => ({ value: m.profile_id, label: m.person.full_name })), { value: 'other', label: 'Other (not on the list)' }]} />
          </div>
          {otherOn && (
            <div className="mt-2">
              <TextInput value={f.helper_other.trim()} onChange={(e) => setF((x) => ({ ...x, helper_other: e.target.value || ' ' }))} placeholder="Their name, e.g. Bob (labourer)" />
              <p className="mt-1 text-[11px] text-white/40">Their hours are not on this sheet. The office adds their day and pay from your note.</p>
            </div>
          )}
        </Field>

        {/* 2. the sheet itself: lines, like the invoice */}
        <Card className="mb-5 overflow-hidden">
          <div className="flex items-baseline justify-between border-b border-white/10 px-4 py-3">
            <p className="text-sm font-bold text-white">Day {dayNo} - what to charge</p>
            <p className="text-[11px] text-white/40">qty × £ each</p>
          </div>
          <div className="divide-y divide-white/5">
            {f.lines.map((l, i) => {
              const fixed = ['r1', 'r2', 'h1', 'h2'].includes(l.kind)
              return (
                <div key={i} className="px-4 py-3">
                  <div className="grid grid-cols-[1fr_auto] items-center gap-2 *:min-w-0">
                    <Select value={l.kind} onChange={(e) => setLine(i, { kind: e.target.value, price: { r1: standard, r2: oohRate, h1: standard, h2: oohRate, gas, mat: l.kind === 'mat' ? l.price : '' }[e.target.value], ...(e.target.value === 'mat' && l.kind !== 'mat' ? { description: '', supplier: '', qty: 1, paid_by: 'me' } : {}) })}
                      options={KINDS.filter((k) => f.helper_id || !['h1', 'h2'].includes(k)).map((k) => ({ value: k, label: kindLabel[k] }))} />
                    <button type="button" onClick={() => removeLine(i)} className="px-1 text-white/30 hover:text-red-300" aria-label="Remove line">✕</button>
                  </div>
                  {l.kind === 'mat' && (
                    <div className="mt-2 grid grid-cols-[1fr_1fr] gap-2 *:min-w-0">
                      <TextInput value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} placeholder="What it was" />
                      <TextInput value={l.supplier} onChange={(e) => setLine(i, { supplier: e.target.value })} placeholder="Supplier" />
                    </div>
                  )}
                  <div className="mt-2 grid grid-cols-[1fr_1fr_1fr] items-center gap-2 *:min-w-0">
                    <div className="relative"><NumberInput step={unitOf[l.kind] === 'hr' ? '0.5' : '1'} min="0" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} placeholder="Qty" aria-label="Quantity" className="pr-12" /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-white/35">{unitOf[l.kind]}</span></div>
                    <div className="relative"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-white/35">£</span><NumberInput min="0" step="0.01" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} placeholder={l.kind === 'mat' ? 'cost each' : 'each'} aria-label="Price each" disabled={fixed} className={`pl-7 ${fixed ? 'opacity-60' : ''}`} /></div>
                    <div className="text-right text-base font-bold tabular text-white">{formatGBP(lineTotal(l))}{l.kind === 'mat' && markup > 0 && <span className="block text-[10px] font-normal text-white/35">cost +{markup}%</span>}</div>
                  </div>
                  {l.kind === 'mat' && f.helper_id && (
                    <div className="mt-2 flex items-center gap-1 text-[11px] text-white/45">
                      Paid by
                      {[['me', 'Me'], ['helper', helperFirst]].map(([v, lab]) => (
                        <button key={v} type="button" onClick={() => setLine(i, { paid_by: v })} className={`rounded-full px-2.5 py-0.5 font-semibold ${(l.paid_by || 'me') === v ? 'accent-bg text-black' : 'bg-white/10 text-white/60'}`}>{lab}</button>
                      ))}
                      <span className="ml-auto text-white/30">whoever paid gets it back</span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <div className="border-t border-white/10 px-4 py-3">
            <Select value="" onChange={(e) => addLine(e.target.value)} placeholder="+ Add a line" options={addOptions} />
          </div>
          {f.helper_id && bottles > 0 && (
            <label className="flex items-center gap-2 border-t border-white/10 px-4 py-3 text-sm text-white/75">
              <input type="checkbox" checked={f.split_gas} onChange={(e) => setF((x) => ({ ...x, split_gas: e.target.checked }))} className="h-4 w-4 accent-[#f5c518]" />
              Split the tracer gas pay with {helperFirst} - half each
            </label>
          )}
          <div className="space-y-1 border-t border-white/10 bg-white/[0.03] px-4 py-3 text-sm">
            {prevLines.map((l) => <Row key={l.label} label={l.label} v={l.v} />)}
            {prevLines.length > 0 && <Row label={`Day ${dayNo} - today`} v={daySub} />}
            <Row label="Subtotal" v={custSub} />
            <Row label={`VAT ${division.vat_rate}%`} v={custVat} />
            <div className="flex items-baseline justify-between border-t border-white/10 pt-2">
              <span className="text-sm font-bold text-white">{invoicesToday ? (prevLines.length ? 'Customer pays - whole job' : 'Customer pays today') : 'Running total - invoiced at the end'}</span>
              <span className="accent text-xl font-extrabold tabular">{formatGBP(custSub + custVat)}</span>
            </div>
          </div>
        </Card>
        {mats.some((m) => m.description) && (
          <Field label="Receipts for the materials">
            <PhotoPicker step="receipts" photos={f.receipts} onChange={set('receipts')} max={10} />
          </Field>
        )}

        {/* 3. what was done, and what happens next */}
        <Field label={previous.length || continuing ? `What you did today (day ${dayNo})` : 'Summary of the work done'}>
          <Dictate value={f.summary} onChange={set('summary')} rows={3} placeholder="e.g. Traced the leak to the hallway heating flow pipe, opened the screed and capped the joint. System refilled and holding pressure." />
        </Field>
        <Field label="Notes for the office"><TextArea rows={2} value={f.office_notes} onChange={set('office_notes')} /></Field>

        {/* The sheet opens as a return-visit sheet or a finishing sheet from the
            job page, so only that version's fields show. The choice is only
            asked when it arrived without one. */}
        {!f.complete && (
          <Field label="At the end of today">
            <OptionGrid value={f.complete} onChange={set('complete')} options={[
              { value: 'yes', label: 'Job finished - this is the last day', disabled: !(reportFiled && remedialDone), hint: reportFiled && remedialDone ? undefined : !reportFiled ? 'File the Leak Detection Report first' : 'Fill in the remedial works on the report first' },
              { value: 'no', label: 'Request a return visit' },
            ]} />
          </Field>
        )}
        {continuing && (
          <>
            <div className="grid grid-cols-2 gap-3 *:min-w-0 *:overflow-hidden">
              <Field label="Return on"><TimeInput type="date" min={today} value={f.next_date} onChange={set('next_date')} /></Field>
              <Field label="At"><TimeInput value={f.next_time} onChange={set('next_time')} /></Field>
            </div>
            {reportFiled && remedialDone && <p className="-mt-2 mb-5 text-xs text-white/40">Job actually finished? <button type="button" onClick={() => set('complete')('yes')} className="accent font-semibold">Switch to finishing the job</button></p>}
          </>
        )}
        {complete && !editing && <p className="-mt-1 mb-5 text-xs text-white/40">Not finishing today? <button type="button" onClick={() => set('complete')('no')} className="accent font-semibold">Request a return visit instead</button></p>}
        {needReport && (
          <Card className="mb-5 border-amber-500/25 bg-amber-500/5 p-3 text-sm text-amber-200">
            {!reportFiled ? 'File the Leak Detection Report before finishing the job - the final invoice goes out with it complete.' : 'Fill in the remedial works required on the report (section 1.4) before finishing the job.'}{' '}
            <Link to={`/field/job/${job.id}/report`} className="font-semibold underline">Open the report</Link>
          </Card>
        )}

        {/* 4. what the engineer earns from it */}
        {myPay && (
          <Card className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Your pay for today</p>
            <div className="mt-2 space-y-1.5 text-sm">
              <Row label={`Labour - ${totalHours} hr${oohHours > 0 ? ` (${oohHours} out of hours)` : ''}`} v={myPay.labour} />
              {myPay.gas > 0 && <Row label={`Tracer gas - ${bottles} bottle${bottles === 1 ? '' : 's'}${splitGas ? ' - your half' : ''}`} v={myPay.gas} />}
              {myMatsCost > 0 && <Row label={`Materials you paid for${myPay.capped ? ' (capped)' : ''}`} v={myPay.materials} />}
            </div>
            <div className="mt-3 flex items-baseline justify-between border-t border-white/10 pt-3">
              <span className="text-sm font-bold text-white">You earn</span><span className="text-xl font-extrabold tabular text-white">{formatGBP(myPay.total)}</span>
            </div>
            <p className="mt-2 text-[11px] text-white/35">Released once the customer pays. {f.helper_id ? `${helperFirst}'s pay is worked out the same way from their lines.` : ''}</p>
          </Card>
        )}
        {error && <p className="mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{error}</p>}
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t border-white/10 bg-black px-4 py-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        {confirmSkip && (
          <div className="mb-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm text-amber-100">
            <p className="font-bold">Before you submit</p>
            {confirmSkip.map((g) => <div key={g.key} className="mt-2 flex flex-wrap items-center justify-between gap-2"><span>{g.text}</span><button type="button" onClick={() => { g.add(); setConfirmSkip(null) }} className="rounded-lg bg-amber-300 px-3 py-1.5 text-xs font-bold text-black">Add the line</button></div>)}
            <p className="mt-3 text-xs text-amber-100/80">Submitting without them puts your name against it on the invoice notes.</p>
            <div className="mt-2 flex gap-2"><button type="button" onClick={() => setConfirmSkip(null)} className="flex-1 rounded-lg border border-white/20 py-2 text-xs font-semibold text-white">Go back</button><button type="button" onClick={submit} className="flex-1 rounded-lg bg-white/10 py-2 text-xs font-semibold text-white">Submit without them</button></div>
          </div>
        )}
        <div className="flex gap-3">
        <Button variant="ghost" className="flex-1" onClick={() => navigate(back)}>Cancel</Button>
        <Button className="flex-[2]" disabled={!ok || busy} onClick={submit}>
          {busy ? 'Submitting…' : editing ? 'Update job sheet' : continuing ? `Submit - return ${fmtDay(f.next_date).toLowerCase()}` : 'Submit job sheet'}
        </Button>
        </div>
      </div>
    </div>
  )
}

const Row = ({ label, v }) => (
  <div className="flex items-baseline justify-between"><span className="text-white/55">{label}</span><span className="tabular text-white/85">{formatGBP(v)}</span></div>
)
