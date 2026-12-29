import { useEffect } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useDivision } from '../../context/DivisionContext'
import Logo from '../../components/Logo'
import { HomeIcon, ListIcon, PersonIcon } from '../../components/icons'
import NotificationBell from '../../components/NotificationBell'

const TABS = [
  { to: '/field', end: true, label: 'Today', icon: HomeIcon },
  { to: '/field/jobs', label: 'My jobs', icon: ListIcon },
  { to: '/field/profile', label: 'Profile', icon: PersonIcon },
]

// Mobile shell for engineers and surveyors. One division, no switcher.
export default function FieldLayout() {
  useEffect(() => { document.title = 'HUBB Group · Engineer' }, [])
  const { division } = useDivision()
  return (
    <div className="flex min-h-full flex-col bg-neutral-950">
      <header className="flex items-center justify-between border-b border-white/10 bg-black px-4 pb-3"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}>
        <span className="w-9" />
        <Logo subtitle={division?.name} center />
        <NotificationBell />
      </header>
      <main className="flex-1 overflow-y-auto px-4 py-5 pb-28"><Outlet /></main>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-white/10 bg-black" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {TABS.map((t) => {
          const Icon = t.icon
          return (
            <NavLink key={t.to} to={t.to} end={t.end}
              className={({ isActive }) => `flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold ${isActive ? 'accent' : 'text-white/45'}`}>
              <Icon width="22" height="22" />{t.label}
            </NavLink>
          )
        })}
      </nav>
    </div>
  )
}
