// Form primitives for the survey form — dark theme, large tap targets (≥48px).

export function Field({ label, hint, children }) {
  return (
    <div className="mb-5">
      <label className="mb-2 block text-sm font-semibold text-white/80">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-white/40">{hint}</p>}
    </div>
  )
}

const inputCls =
  'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-brand-white placeholder-white/40 outline-none focus:border-brand-yellow focus:ring-2 focus:ring-brand-yellow/30'

export function TextInput(props) {
  return <input {...props} className={inputCls} />
}

export function NumberInput(props) {
  return (
    <input
      type="number"
      inputMode="decimal"
      {...props}
      className={inputCls}
    />
  )
}

export function TextArea({ rows = 4, ...props }) {
  return <textarea rows={rows} {...props} className={inputCls} />
}

export function Select({ options, placeholder = 'Select…', value, onChange, ...rest }) {
  return (
    <div className="relative">
      <select
        value={value ?? ''}
        onChange={onChange}
        {...rest}
        className={`${inputCls} appearance-none pr-10 ${
          value ? 'text-brand-white' : 'text-white/40'
        }`}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value} className="text-black">
            {o.label}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-white/40">
        ▾
      </span>
    </div>
  )
}

// Single-select big buttons.
export function OptionGrid({ options, value, onChange, cols = 1 }) {
  const colCls = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3' }[cols] || 'grid-cols-1'
  return (
    <div className={`grid gap-2 ${colCls}`}>
      {options.map((o) => {
        const active = value === o.value
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={`min-h-12 rounded-xl border px-4 py-3 text-base font-semibold transition ${
              active
                ? 'border-brand-yellow bg-brand-yellow text-brand-black'
                : 'border-white/15 bg-white/5 text-brand-white active:bg-white/10'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// Multi-select big buttons (value is an array).
export function MultiOptionGrid({ options, value = [], onChange }) {
  function toggle(v) {
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  }
  return (
    <div className="grid grid-cols-1 gap-2">
      {options.map((o) => {
        const active = value.includes(o.value)
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => toggle(o.value)}
            className={`flex min-h-12 items-center justify-between rounded-xl border px-4 py-3 text-base font-semibold transition ${
              active
                ? 'border-brand-yellow bg-brand-yellow text-brand-black'
                : 'border-white/15 bg-white/5 text-brand-white active:bg-white/10'
            }`}
          >
            {o.label}
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-md border-2 text-sm ${
                active
                  ? 'border-brand-black bg-brand-black text-brand-yellow'
                  : 'border-white/30'
              }`}
            >
              {active ? '✓' : ''}
            </span>
          </button>
        )
      })}
    </div>
  )
}
