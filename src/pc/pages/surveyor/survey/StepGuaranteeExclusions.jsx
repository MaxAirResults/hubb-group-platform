import { Field, TextArea } from '../../../components/form'
import { GUARANTEE_EXCLUSIONS } from '../../../lib/surveyOptions'

// Required survey section. Site conditions ticked here become the exclusions on
// the customer's guarantee certificate. Untouched = no boxes AND Other empty;
// guarantee_exclusions_completed_at tracks whether it's been completed.
export default function StepGuaranteeExclusions({ data, patch, showError }) {
  const selected = data.guarantee_exclusions ?? []
  const other = data.guarantee_exclusions_other ?? ''

  function apply(next) {
    const excl = next.guarantee_exclusions ?? selected
    const oth = next.guarantee_exclusions_other ?? other
    const touched = excl.length > 0 || oth.trim().length > 0
    patch({
      ...next,
      guarantee_exclusions_completed_at: touched
        ? data.guarantee_exclusions_completed_at || new Date().toISOString()
        : null,
    })
  }
  function toggle(key) {
    const nx = selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]
    apply({ guarantee_exclusions: nx })
  }

  const untouched = selected.length === 0 && !other.trim()

  return (
    <div>
      <p className="mb-4 rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-white/60">
        Tick every condition present at this property. These are recorded on the customer's
        guarantee certificate as exclusions. If none apply, tick nothing and write
        "None identified" in Other.
      </p>

      {showError && untouched && (
        <p className="mb-4 rounded-xl border border-status-declined/40 bg-status-declined/10 px-4 py-3 text-sm font-medium text-status-declined">
          This section is required. Tick any conditions that apply, or write "None identified"
          in Other, before finishing the survey.
        </p>
      )}

      <div className="space-y-2">
        {GUARANTEE_EXCLUSIONS.map((ex) => {
          const on = selected.includes(ex.key)
          return (
            <button
              key={ex.key}
              type="button"
              onClick={() => toggle(ex.key)}
              className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${
                on ? 'border-brand-yellow bg-brand-yellow/10' : 'border-white/15 bg-white/5'
              }`}
            >
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs font-bold ${
                  on ? 'border-brand-yellow bg-brand-yellow text-brand-black' : 'border-white/30 text-transparent'
                }`}
              >
                ✓
              </span>
              <span className="text-sm text-brand-white">{ex.label}</span>
            </button>
          )
        })}
      </div>

      <Field label="Other" hint='Anything else — or write "None identified" if nothing applies.'>
        <TextArea
          rows={3}
          value={other}
          onChange={(e) => apply({ guarantee_exclusions_other: e.target.value })}
          placeholder="e.g. None identified"
        />
      </Field>
    </div>
  )
}
