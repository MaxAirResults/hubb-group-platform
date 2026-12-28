import { useState } from 'react'
import { Field, TextInput, TextArea, OptionGrid, NumberInput, Select } from '../../../components/form'
import { UNITS } from '../../../lib/money'

const REC_URGENCY = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
]

const blank = { work_item: '', specification: '', quantity: '', unit: 'item', is_damp_proofing: false, urgency: '' }

// Surveyor specifies the works required — NO pricing. The office prices these
// into the customer's quote (they pre-fill the quote builder).
export default function Step6Recommendations({ data, patch }) {
  const recs = data.recommendations ?? []
  const [editing, setEditing] = useState(recs.length === 0 ? null : -1)

  function save(next) {
    patch({ recommendations: next })
  }
  function update(i, field, value) {
    save(recs.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)))
  }
  function add() {
    const next = [...recs, { ...blank }]
    save(next)
    setEditing(next.length - 1)
  }
  function remove(i) {
    save(recs.filter((_, idx) => idx !== i))
    setEditing(-1)
  }

  return (
    <div>
      <p className="mb-4 rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-white/60">
        Specify every item of work required, with as much detail as you can. The office prices
        these into the customer's quote — you don't add any prices here.
      </p>

      <div className="space-y-3">
        {recs.map((rec, i) =>
          editing === i ? (
            <RecEditor
              key={i}
              rec={rec}
              index={i}
              onChange={(field, value) => update(i, field, value)}
              onDone={() => setEditing(-1)}
              onDelete={() => remove(i)}
            />
          ) : (
            <button
              key={i}
              type="button"
              onClick={() => setEditing(i)}
              className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 p-4 text-left active:bg-white/10"
            >
              <div className="min-w-0 flex-1 pr-3">
                <p className="truncate text-base font-bold text-brand-white">
                  {i + 1}. {rec.work_item || 'Untitled work'}
                  {rec.is_damp_proofing && <span className="ml-2 text-xs font-semibold text-brand-yellow">DPC</span>}
                </p>
                <p className="truncate text-sm text-white/50">
                  {[rec.quantity && `${rec.quantity} ${rec.unit || ''}`.trim(), rec.specification]
                    .filter(Boolean)
                    .join(' · ') || 'Tap to add detail'}
                </p>
              </div>
              <span className="text-sm font-semibold text-brand-yellow">Edit</span>
            </button>
          )
        )}
      </div>

      <button
        type="button"
        onClick={add}
        className="mt-4 w-full rounded-xl border-2 border-dashed border-brand-yellow/50 py-3 text-base font-bold text-brand-yellow active:bg-brand-yellow/10"
      >
        + Add Work
      </button>

      <div className="mt-6 border-t border-white/10 pt-5">
        <Field
          label="Estimated duration of works"
          hint="Roughly how long the remedial works will take. This becomes the timescale on the works team's Scope of Works."
        >
          <TextInput
            value={data.works_duration ?? ''}
            onChange={(e) => patch({ works_duration: e.target.value })}
            placeholder="e.g. 2–3 days"
          />
        </Field>
      </div>
    </div>
  )
}

function RecEditor({ rec, index, onChange, onDone, onDelete }) {
  return (
    <div className="rounded-xl border border-brand-yellow/40 bg-white/5 p-4">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-brand-yellow">
        Work {index + 1}
      </p>
      <Field label="Work required">
        <TextInput
          value={rec.work_item}
          onChange={(e) => onChange('work_item', e.target.value)}
          placeholder="e.g. Chemical damp-proof course"
        />
      </Field>
      <Field label="Detailed specification" hint="Method, materials, extent — the more detail the better.">
        <TextArea
          rows={4}
          value={rec.specification}
          onChange={(e) => onChange('specification', e.target.value)}
          placeholder="e.g. Inject silicone-cream DPC to lowest mortar joint; hack off plaster to 1.2m; three-coat salt-retardant render."
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Quantity / measurement">
          <NumberInput
            value={rec.quantity}
            onChange={(e) => onChange('quantity', e.target.value)}
            placeholder="e.g. 15"
          />
        </Field>
        <Field label="Unit">
          <Select
            options={UNITS}
            value={rec.unit}
            placeholder="unit"
            onChange={(e) => onChange('unit', e.target.value)}
          />
        </Field>
      </div>
      <label className="mb-4 flex items-center gap-2 text-sm text-brand-white">
        <input
          type="checkbox"
          checked={!!rec.is_damp_proofing}
          onChange={(e) => onChange('is_damp_proofing', e.target.checked)}
          className="h-4 w-4 accent-brand-yellow"
        />
        Damp proofing work (guaranteed)
      </label>
      <Field label="Urgency">
        <OptionGrid
          cols={3}
          options={REC_URGENCY}
          value={rec.urgency}
          onChange={(v) => onChange('urgency', v)}
        />
      </Field>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onDelete}
          className="rounded-xl border border-status-declined/40 px-4 py-3 text-sm font-semibold text-status-declined active:bg-status-declined/10"
        >
          Delete
        </button>
        <button
          type="button"
          onClick={onDone}
          className="flex-1 rounded-xl bg-brand-yellow py-3 text-base font-bold text-brand-black active:brightness-95"
        >
          Done
        </button>
      </div>
    </div>
  )
}
