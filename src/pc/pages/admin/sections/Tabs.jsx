import { useSearchParams } from 'react-router-dom'

// Section header with tabs kept in the URL (?tab=) so the back button and
// refresh land where you were.
export function useTab(tabs, fallback) {
  const [sp, setSp] = useSearchParams()
  const current = tabs.some((t) => t.key === sp.get('tab')) ? sp.get('tab') : fallback || tabs[0].key
  const set = (k) => { const n = new URLSearchParams(sp); n.set('tab', k); setSp(n, { replace: true }) }
  return [current, set]
}

export function SectionHeader({ title, subtitle, tabs, tab, onTab, right }) {
  return (
    <div className="border-b border-white/10 px-6 pt-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-brand-white">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-white/50">{subtitle}</p>}
        </div>
        {right}
      </div>
      <div className="-mb-px mt-4 flex gap-1 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
        {tabs.map((t) => (
          <button key={t.key} onClick={() => onTab(t.key)}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm font-semibold transition ${tab === t.key ? 'border-brand-yellow text-brand-white' : 'border-transparent text-white/50 hover:text-white/80'}`}>
            {t.label}{t.count != null && t.count > 0 && <span className="ml-1.5 rounded-full bg-white/10 px-1.5 py-0.5 text-[11px]">{t.count}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

export const Stat = ({ label, value, hint }) => (
  <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
    <p className="text-2xl font-extrabold text-brand-white">{value}</p>
    <p className="text-xs font-semibold text-white/50">{label}</p>
    {hint && <p className="mt-0.5 text-[11px] text-white/35">{hint}</p>}
  </div>
)
