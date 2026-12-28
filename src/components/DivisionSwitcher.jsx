import { useEffect, useRef, useState } from 'react'
import { useDivision, ALL } from '../context/DivisionContext'
import { CheckCircleIcon, LayersIcon } from './icons'

const Dot = ({ color }) => (
  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
)

// Sits at the top of the office sidebar. A person with one division and no
// group view never sees a menu - just their team's name.
export default function DivisionSwitcher() {
  const { divisions, division, isAll, canSeeAll, select } = useDivision()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    const onDoc = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  if (divisions.length <= 1 && !canSeeAll) {
    return (
      <div className="flex items-center gap-2 px-1 py-1">
        <Dot color={division?.accent} />
        <span className="text-sm font-bold text-white">{division?.name ?? 'HUBB Group'}</span>
      </div>
    )
  }

  const pick = (id) => { select(id); setOpen(false) }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Switch division"
        className="flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-left transition hover:bg-white/10"
      >
        {isAll ? <LayersIcon width="16" height="16" className="shrink-0 text-white/60" /> : <Dot color={division?.accent} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-white">{isAll ? 'All divisions' : division?.name}</span>
          <span className="block truncate text-[11px] text-white/40">{isAll ? 'Group view' : division?.legal_entity}</span>
        </span>
        <span className="text-white/40">▾</span>
      </button>

      {open && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-white/10 bg-neutral-900 shadow-2xl shadow-black/60">
          {divisions.map((d) => (
            <button key={d.id} onClick={() => pick(d.id)}
              className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition hover:bg-white/5">
              <Dot color={d.accent} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white">{d.name}</span>
                <span className="block truncate text-[11px] text-white/40">{d.legal_entity}</span>
              </span>
              {!isAll && division?.id === d.id && <CheckCircleIcon width="16" height="16" style={{ color: d.accent }} />}
            </button>
          ))}
          {canSeeAll && (
            <button onClick={() => pick(ALL)}
              className="flex w-full items-center gap-2.5 border-t border-white/10 px-3 py-2.5 text-left transition hover:bg-white/5">
              <LayersIcon width="16" height="16" className="shrink-0 text-white/60" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-white">All divisions</span>
                <span className="block text-[11px] text-white/40">Owner only - everything at once</span>
              </span>
              {isAll && <CheckCircleIcon width="16" height="16" className="text-white/60" />}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
