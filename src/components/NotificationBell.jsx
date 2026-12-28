import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../data/store'
import { notificationsFor } from '../data/queries'
import { useAuth } from '../context/AuthContext'
import { useDivision } from '../context/DivisionContext'
import { BellIcon } from './icons'

const TONE = { accent: 'accent-bg', amber: 'bg-amber-400', red: 'bg-red-400', green: 'bg-emerald-400' }

// What needs you right now. Derived from the data every render - nothing to
// mark read, it simply goes when the thing is dealt with.
export default function NotificationBell({ align = 'right' }) {
  const s = useStore()
  const { profile } = useAuth()
  const { divisionId, isAll, isField } = useDivision()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const items = notificationsFor(s, profile, isAll ? null : divisionId, isField)

  useEffect(() => {
    const onDoc = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-label="Notifications" className="relative rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white">
        <BellIcon width="22" height="22" />
        {items.length > 0 && <span className="accent-bg absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-black">{items.length}</span>}
      </button>
      {open && (
        <div className={`absolute top-full z-40 mt-1.5 w-80 overflow-hidden rounded-xl border border-white/10 bg-neutral-900 shadow-2xl shadow-black/60 ${align === 'right' ? 'right-0' : 'left-0'}`}>
          {items.length ? items.map((n) => (
            <Link key={n.id} to={n.to} onClick={() => setOpen(false)} className="flex gap-3 border-b border-white/5 px-3 py-2.5 last:border-0 hover:bg-white/5">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE[n.tone]}`} />
              <span className="min-w-0"><span className="block truncate text-sm text-white">{n.text}</span><span className="block truncate text-[11px] text-white/45">{n.sub}</span></span>
            </Link>
          )) : <p className="px-3 py-6 text-center text-sm text-white/40">Nothing needs you.</p>}
        </div>
      )}
    </div>
  )
}
