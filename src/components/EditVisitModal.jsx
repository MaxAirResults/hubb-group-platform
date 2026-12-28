import { useState } from 'react'
import { useStore, editVisit } from '../data/store'
import { crewFor, crewLabel, personById, invoiceOfVisit, ratesIn, divisionById, materialsFor } from '../data/queries'
import { fmtDay } from '../lib/dates'
import { formatGBP } from '../lib/money'
import { Modal, Button } from './ui'
import { Field, Select, TextInput } from './form'

// Office corrects who was on site for a day already recorded: the lead and
// their hours, a second person and theirs, and how the second person is paid
// (engineer's share of the day, or a labourer's flat day rate). The customer
// invoice does not change; the day's pay is rewritten.
export default function EditVisitModal({ visit, divisionId, open, onClose }) {
  const s = useStore()
  const division = divisionById(s, divisionId)
  const staff = crewFor(s, divisionId)
  const [f, setF] = useState({
    profile_id: visit?.profile_id || '', hours: String(visit?.hours ?? 0), ooh_hours: String(visit?.ooh_hours ?? 0),
    helper_id: visit?.helper_id || '', helper_hours: String(visit?.helper_hours ?? 0), helper_ooh_hours: String(visit?.helper_ooh_hours ?? 0),
    helper_pay_type: visit?.helper_pay_type || (visit?.helper_id ? personById(s, visit.helper_id)?.pay_type || 'share' : ''),
    helper_day_rate: visit?.helper_day_rate ?? (visit?.helper_id ? personById(s, visit.helper_id)?.day_rate ?? '' : ''),
    helper_gas_pct: String(visit?.helper_gas_pct || 0),
    materials_paid_by: Object.fromEntries(materialsFor(s, visit?.job_id).filter((m) => m.visit_id === visit?.id).map((m) => [m.id, m.paid_by === visit?.helper_id && visit?.helper_id ? visit.helper_id : visit?.profile_id])),
  })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!visit) return null
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const n = (x) => Math.max(0, Number(x) || 0)

  // when a second person is picked, start from how they are normally paid
  const pickHelper = (e) => {
    const id = e.target.value === 'none' ? '' : e.target.value
    const p = personById(s, id)
    setF((x) => ({ ...x, helper_id: id, helper_pay_type: id ? (x.helper_pay_type || p?.pay_type || 'share') : '', helper_day_rate: id && !x.helper_day_rate && p?.day_rate ? String(p.day_rate) : x.helper_day_rate }))
  }
  const dayRate = f.helper_id && f.helper_pay_type === 'day_rate'
  const ok = f.profile_id && n(f.hours) + n(f.ooh_hours) > 0 &&
    (!f.helper_id || (f.helper_id !== f.profile_id && n(f.helper_hours) + n(f.helper_ooh_hours) > 0 && (!dayRate || n(f.helper_day_rate) > 0)))

  // preview, same sums as the server: the day's invoiced rates, else the rate card
  const inv = invoiceOfVisit(s, visit)
  const line = (re) => (inv?.lines || []).find((l) => re.test(l.description || ''))
  const card = (m) => ratesIn(s, divisionId).find((r) => r.description.includes(m))?.unit_price || 0
  const rate = Number(line(/rate 1|standard|labour(?!.*out)/i)?.unit_price) || card('hourly') || 130
  const oohRate = Number(line(/rate 2|out[- ]of[- ]hours/i)?.unit_price) || card('Out-of-hours') || rate
  const pay = division?.settings.pay || {}
  const share = (pay.labour_share_pct ?? 45) / 100, gasShare = (pay.gas_share_pct ?? 50) / 100, reimb = (pay.materials_reimburse_pct ?? 100) / 100
  const mats = materialsFor(s, visit.job_id).filter((m) => m.visit_id === visit.id)
  const bottles = Number(visit.tracer_bottles) || (visit.tracer_gas ? 1 : 0)
  const gasPay = bottles * (visit.tracer_price != null ? Number(visit.tracer_price) : card('Tracer') || 0) * gasShare
  const gasPct = f.helper_id ? Math.min(100, n(f.helper_gas_pct)) : 0
  const matsFor = (who) => { const full = mats.filter((m) => (f.materials_paid_by[m.id] || f.profile_id) === who).reduce((t, m) => t + (Number(m.qty) || 0) * (Number(m.unit_cost) || 0), 0) * reimb; return pay.materials_cap != null && full > pay.materials_cap ? pay.materials_cap : full }
  const leadLabour = (n(f.hours) * rate + n(f.ooh_hours) * oohRate) * share
  const helperLabour = !f.helper_id ? 0 : dayRate ? n(f.helper_day_rate) : (n(f.helper_hours) * rate + n(f.helper_ooh_hours) * oohRate) * share
  const leadGas = gasPay * (1 - gasPct / 100), helperGas = f.helper_id ? gasPay * (gasPct / 100) : 0
  const leadMats = matsFor(f.profile_id), helperMats = f.helper_id ? matsFor(f.helper_id) : 0
  const leadPay = leadLabour + leadGas + leadMats, helperPay = helperLabour + helperGas + helperMats
  const first = (id) => personById(s, id)?.full_name?.split(' ')[0] || ''
  // the hours the customer was charged for, so paying more than that is a deliberate choice
  const invoicedHours = (inv?.lines || []).filter((l) => /hour|rate 1|rate 2|labour/i.test(l.description || '') && !/material|gas/i.test(l.description || '')).reduce((t, l) => t + (Number(l.qty) || 0), 0)
  const payingHours = n(f.hours) + n(f.ooh_hours) + (f.helper_id ? n(f.helper_hours) + n(f.helper_ooh_hours) : 0)
  const overHours = inv && invoicedHours > 0 && payingHours > invoicedHours + 0.01

  const save = async () => {
    setBusy(true); setErr('')
    try { await editVisit({ visit_id: visit.id, ...f, helper_id: f.helper_id || null }); onClose() }
    catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  // a plain render helper, not a nested component - a nested component would remount on every keystroke
  const hoursFields = (k1, k2) => (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Rate 1 hours"><TextInput type="number" min="0" step="0.5" value={f[k1]} onChange={set(k1)} /></Field>
      <Field label="Rate 2 hours (out of hours)"><TextInput type="number" min="0" step="0.5" value={f[k2]} onChange={set(k2)} /></Field>
    </div>
  )
  return (
    <Modal open={open} onClose={onClose} title={`Day ${visit.day_no} · ${fmtDay(visit.date)}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></>}>
      <p className="mb-4 text-xs text-white/45">Who was on site and for how long. The customer's invoice stays as it is; the pay for the day is worked out again from this.</p>
      <Field label="Lead engineer">
        <Select value={f.profile_id} onChange={set('profile_id')} placeholder="Choose someone" options={staff.map((m) => ({ value: m.profile_id, label: crewLabel(m) }))} />
      </Field>
      {hoursFields('hours', 'ooh_hours')}
      <div className="my-3 border-t border-white/10" />
      <Field label="Second person">
        <Select value={f.helper_id} onChange={pickHelper} placeholder="Nobody"
          options={[{ value: 'none', label: 'Nobody - just the lead' }, ...staff.filter((m) => m.profile_id !== f.profile_id).map((m) => ({ value: m.profile_id, label: crewLabel(m) }))]} />
      </Field>
      {f.helper_id && (
        <>
          {hoursFields('helper_hours', 'helper_ooh_hours')}
          <Field label="How they are paid for this day">
            <Select value={f.helper_pay_type} onChange={set('helper_pay_type')} options={[{ value: 'share', label: 'Engineer - share of their hours' }, { value: 'day_rate', label: 'Labourer - flat day rate, the rest stays with HUBB' }]} />
          </Field>
          {dayRate && <Field label="Day rate (£)"><TextInput type="number" min="0" step="5" value={f.helper_day_rate} onChange={set('helper_day_rate')} /></Field>}
          {bottles > 0 && (
            <Field label={`Tracer gas pay (${formatGBP(gasPay)}) - ${first(f.helper_id) || 'second person'}'s share`}>
              <div className="flex flex-wrap items-center gap-1.5">
                {[[0, `${first(f.profile_id) || 'Lead'} only`], [50, 'Half each'], [100, `${first(f.helper_id) || 'Second'} only`]].map(([v, l]) => (
                  <button key={v} type="button" onClick={() => setF((x) => ({ ...x, helper_gas_pct: String(v) }))} className={`rounded-full px-3 py-1 text-xs font-semibold ${gasPct === v ? 'accent-bg text-black' : 'bg-white/10 text-white/60 hover:bg-white/15'}`}>{l}</button>
                ))}
                <span className="ml-auto flex items-center gap-1 text-xs text-white/50"><TextInput type="number" min="0" max="100" step="5" value={f.helper_gas_pct} onChange={set('helper_gas_pct')} className="w-20" /> %</span>
              </div>
            </Field>
          )}
          {mats.length > 0 && (
            <Field label="Materials - who paid, so they get it back">
              <ul className="space-y-1.5">
                {mats.map((m) => (
                  <li key={m.id} className="flex items-center gap-2 text-xs">
                    <span className="min-w-0 flex-1 truncate text-white/75">{m.description} <span className="text-white/35">· {formatGBP((Number(m.qty) || 0) * (Number(m.unit_cost) || 0))}</span></span>
                    {[f.profile_id, f.helper_id].map((id) => (
                      <button key={id} type="button" onClick={() => setF((x) => ({ ...x, materials_paid_by: { ...x.materials_paid_by, [m.id]: id } }))} className={`rounded-full px-2.5 py-0.5 font-semibold ${(f.materials_paid_by[m.id] || f.profile_id) === id ? 'accent-bg text-black' : 'bg-white/10 text-white/60'}`}>{first(id)}</button>
                    ))}
                  </li>
                ))}
              </ul>
            </Field>
          )}
        </>
      )}
      <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/60">
        Pay for the day: <span className="font-semibold text-white">{first(f.profile_id) || 'Lead'} {formatGBP(leadPay)}</span> <span className="text-white/40">({formatGBP(leadLabour)} labour{leadGas ? ` + ${formatGBP(leadGas)} gas` : ''}{leadMats ? ` + ${formatGBP(leadMats)} materials` : ''})</span>
        {f.helper_id && <> · <span className="font-semibold text-white">{first(f.helper_id)} {formatGBP(helperPay)}</span> <span className="text-white/40">({formatGBP(helperLabour)} {dayRate ? 'day rate' : 'labour'}{helperGas ? ` + ${formatGBP(helperGas)} gas` : ''}{helperMats ? ` + ${formatGBP(helperMats)} materials` : ''})</span></>}
        <span className="block text-[11px] text-white/35">At £{rate}/hr rate 1{n(f.ooh_hours) + n(f.helper_ooh_hours) > 0 ? ` and £${oohRate}/hr rate 2` : ''}, {Math.round(share * 100)}% labour share.</span>
      </div>
      {overHours && <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">The customer was charged for {invoicedHours} hours on {inv.number}, but these hours add up to {payingHours}. The invoice does not change here - if the extra hours should be charged, amend the invoice; if not, bring the hours in line.</p>}
      {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
    </Modal>
  )
}
