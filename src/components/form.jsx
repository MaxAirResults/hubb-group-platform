// Form primitives - dark, big tap targets (≥48px on the field forms). The
// selected state is the active division's accent, so a Leak form reads cyan
// and a Property Care one reads yellow with no per-form styling.

export function Field({ label, hint, children, className = '' }) {
  return (
    <div className={`mb-5 ${className}`}>
      <label className="mb-2 block text-sm font-semibold text-white/80">{label}</label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-white/40">{hint}</p>}
    </div>
  )
}

export const inputCls =
  'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-white placeholder-white/35 outline-none focus:accent-border focus:ring-2 focus:ring-[var(--accent-soft)]'

export const TextInput = (p) => <input {...p} className={`${inputCls} ${p.className || ''}`} />
export const NumberInput = (p) => <input type="number" inputMode="decimal" {...p} className={`${inputCls} ${p.className || ''}`} />
export const TextArea = ({ rows = 4, ...p }) => <textarea rows={rows} {...p} className={inputCls} />

// Date and time pickers. iOS Safari sizes these to its native control and
// ignores the width they are given, so the box is a clipping wrapper and the
// input sits inside it: two in a row can never overlap.
export const TimeInput = ({ type = 'time', className = '', ...p }) => (
  <div className={`min-w-0 overflow-hidden rounded-xl border border-white/15 bg-white/5 focus-within:accent-border focus-within:ring-2 focus-within:ring-[var(--accent-soft)] ${className}`}>
    <input type={type} {...p} className="block h-12 w-full min-w-0 max-w-full bg-transparent px-4 text-base text-white outline-none" />
  </div>
)

export function Select({ options, placeholder = 'Select…', value, onChange, ...rest }) {
  return (
    <div className="relative">
      <select
        value={value ?? ''}
        onChange={onChange}
        {...rest}
        className={`${inputCls} appearance-none pr-10 ${value ? 'text-white' : 'text-white/40'}`}
      >
        <option value="" disabled>{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-white/40">▾</span>
    </div>
  )
}

const optBase = 'min-h-12 rounded-xl border px-4 py-3 text-left text-base font-semibold transition'
const optOff = 'border-white/15 bg-white/5 text-white active:bg-white/10'
const optOn = 'accent-bg accent-border text-black'

export function OptionGrid({ options, value, onChange, cols = 1 }) {
  const c = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' }[cols]
  return (
    <div className={`grid gap-2 ${c}`}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => !o.disabled && onChange(o.value)} disabled={o.disabled} aria-disabled={o.disabled}
          className={`${optBase} ${o.disabled ? 'cursor-not-allowed border-white/10 bg-white/[0.03] text-white/35' : value === o.value ? optOn : optOff}`}>
          {o.label}
          {o.hint && <span className={`block text-xs font-normal ${o.disabled ? 'text-white/30' : value === o.value ? 'text-black/60' : 'text-white/45'}`}>{o.hint}</span>}
        </button>
      ))}
    </div>
  )
}

export function MultiOptionGrid({ options, value = [], onChange, cols = 1 }) {
  const c = { 1: 'grid-cols-1', 2: 'grid-cols-2' }[cols]
  const toggle = (v) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  return (
    <div className={`grid gap-2 ${c}`}>
      {options.map((o) => {
        const on = value.includes(o.value)
        return (
          <button key={o.value} type="button" onClick={() => toggle(o.value)}
            className={`${optBase} flex items-center justify-between ${on ? optOn : optOff}`}>
            <span>{o.label}</span>
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-sm ${on ? 'border-black bg-black accent' : 'border-white/30'}`}>
              {on ? '✓' : ''}
            </span>
          </button>
        )
      })}
    </div>
  )
}
