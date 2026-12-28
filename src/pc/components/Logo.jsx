// HUBB Group Property Care wordmark. `light` renders for dark backgrounds.
export default function Logo({ light = false, className = '' }) {
  return (
    <div className={`flex flex-col items-center leading-tight ${className}`}>
      <span className="text-2xl font-extrabold tracking-tight">
        <span className="text-brand-yellow">HUBB</span>{' '}
        <span className={light ? 'text-brand-white' : 'text-brand-black'}>
          Group
        </span>
      </span>
      <span
        className={`text-xs font-semibold uppercase tracking-[0.25em] ${
          light ? 'text-brand-white/70' : 'text-brand-black/60'
        }`}
      >
        Property Care
      </span>
    </div>
  )
}
