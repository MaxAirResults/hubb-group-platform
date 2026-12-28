import { useState } from 'react'
import { useStore, upsertRate, deleteRate, setDivisionPay, setDivisionSetting } from '../../data/store'
import { ratesIn } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Button, Pill, Empty, Modal } from '../../components/ui'
import { Field, TextInput, NumberInput, Select } from '../../components/form'

export default function Rates() {
  const s = useStore()
  const { division, isAll } = useDivision()
  const [editing, setEditing] = useState(null)

  if (isAll) {
    return <>
      <PageHeader title="Rates" subtitle="Every division prices its own work" />
      <Card><Empty>Pick a division in the sidebar.</Empty></Card>
    </>
  }

  const rates = ratesIn(s, division.id)
  const groups = rates.reduce((acc, r) => ((acc[r.category] ||= []).push(r), acc), {})
  const tbc = rates.filter((r) => r.tbc)
  const pay = division.settings.pay
  const markup = division.settings.materials_markup_pct

  return (
    <>
      <PageHeader title="Rates" subtitle={`${division.name} - what the report form and the invoice builder charge`}
        actions={<Button onClick={() => setEditing({ division_id: division.id, category: 'Labour', unit: 'hr', unit_price: '', tbc: false })}>Add a rate</Button>} />

      <div className="space-y-5">
        {Object.entries(groups).map(([cat, items]) => (
          <Card key={cat}>
            <div className="border-b border-white/10 px-5 py-3"><h2 className="text-sm font-bold text-white">{cat}</h2></div>
            {items.map((r) => (
              <button key={r.id} onClick={() => setEditing(r)}
                className="flex w-full items-center gap-3 border-b border-white/5 px-5 py-3.5 text-left transition last:border-0 hover:bg-white/[0.04]">
                <span className="min-w-0 flex-1 text-sm text-white/85">{r.description}</span>
                {r.tbc ? <Pill tone="amber">To confirm</Pill> : (
                  <span className="text-sm font-bold tabular text-white">{formatGBP(r.unit_price)}<span className="text-white/40"> / {r.unit}</span></span>
                )}
                <span className="w-12 text-right text-[11px] text-white/30">ex VAT</span>
              </button>
            ))}
          </Card>
        ))}
        {!rates.length && <Card><Empty>No rates yet.</Empty></Card>}
      </div>

      {pay && (
        <Card className="mt-5">
          <div className="border-b border-white/10 px-5 py-3"><h2 className="text-sm font-bold text-white">Engineer pay - share of each invoice</h2></div>
          <PayRule label="On-site hours" value={pay.labour_share_pct} unit="%" hint="of the hourly rate invoiced" onChange={(v) => setDivisionPay(division.id, { labour_share_pct: v })} />
          <PayRule label="Tracer gas" value={pay.gas_share_pct} unit="%" hint="of the gas invoiced" onChange={(v) => setDivisionPay(division.id, { gas_share_pct: v })} />
          <PayRule label="Materials" value={pay.materials_reimburse_pct} unit="%" hint="of what they paid, reimbursed" onChange={(v) => setDivisionPay(division.id, { materials_reimburse_pct: v })} />
          <PayRule label="Materials cap" value={pay.materials_cap} unit="£" hint="most reimbursed on one job - to confirm" onChange={(v) => setDivisionPay(division.id, { materials_cap: v })} tbcWhenEmpty />
          <div className="border-t border-white/10" />
          <PayRule label="Materials mark-up to customer" value={markup} unit="%" hint="added to cost on the invoice" onChange={(v) => setDivisionSetting(division.id, 'materials_markup_pct', v)} />
        </Card>
      )}

      {tbc.length > 0 && (
        <Card className="mt-5 border-amber-500/25 bg-amber-500/5 p-5">
          <p className="text-sm font-bold text-amber-200">Still to confirm</p>
          <ul className="mt-1 text-sm text-amber-100/80">
            {tbc.map((r) => <li key={r.id}>· {r.description}</li>)}
          </ul>
        </Card>
      )}

      {editing && <RateModal key={editing.id || 'new'} rate={editing} onClose={() => setEditing(null)} />}
    </>
  )
}

// One editable pay rule. Blank = not set yet.
function PayRule({ label, value, unit, hint, onChange, tbcWhenEmpty = false }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-white/5 px-5 py-3 last:border-0">
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-white/85">{label}</span>
        <span className="block text-[11px] text-white/40">{hint}</span>
      </span>
      {tbcWhenEmpty && value == null && <Pill tone="amber">To confirm</Pill>}
      <label className="flex items-center gap-1 text-sm text-white/50">
        {unit === '£' && '£'}
        <input type="number" min="0" step={unit === '£' ? '1' : '1'} defaultValue={value ?? ''} placeholder="-"
          onBlur={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
          className="w-20 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-right text-sm font-bold tabular text-white outline-none focus:border-white/40" />
        {unit === '%' && '%'}
      </label>
    </div>
  )
}

function RateModal({ rate, onClose }) {
  const [f, setF] = useState(rate)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const save = () => {
    upsertRate({ ...f, unit_price: f.unit_price === '' ? null : Number(f.unit_price), tbc: f.unit_price === '' })
    onClose()
  }
  return (
    <Modal open title={rate.id ? 'Edit rate' : 'New rate'} onClose={onClose}
      footer={<>
        {rate.id && <Button variant="danger" onClick={() => { deleteRate(rate.id); onClose() }}>Delete</Button>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button disabled={!f.description} onClick={save}>Save</Button>
      </>}>
      <Field label="Description"><TextInput value={f.description || ''} onChange={set('description')} autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category"><TextInput value={f.category || ''} onChange={set('category')} /></Field>
        <Field label="Unit">
          <Select value={f.unit} onChange={set('unit')} options={[{ value: 'hr', label: 'per hour' }, { value: 'item', label: 'per item' }, { value: 'm', label: 'per metre' }, { value: 'm2', label: 'per m²' }]} />
        </Field>
      </div>
      <Field label="Price ex VAT" hint="Leave blank to mark it as still to confirm.">
        <NumberInput value={f.unit_price ?? ''} onChange={set('unit_price')} placeholder="TBC" />
      </Field>
    </Modal>
  )
}
