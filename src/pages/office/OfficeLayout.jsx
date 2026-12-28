import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useDivision } from '../../context/DivisionContext'
import Logo from '../../components/Logo'
import DivisionSwitcher from '../../components/DivisionSwitcher'
import { ClockIcon, TagIcon, GridIcon, BoltIcon, ListIcon, CalendarIcon, PoundIcon, UsersIcon, PlugIcon, LayersIcon, MenuIcon, FileIcon, PersonIcon, GearIcon, SparkIcon } from '../../components/icons'
import NotificationBell from '../../components/NotificationBell'
import { isWorks } from '../../lib/status'

const NAV = [
  { to: '/office', end: true, label: 'Dashboard', icon: GridIcon },
  { to: '/office/board', label: 'Job board', icon: BoltIcon },
  { to: '/office/jobs', label: 'All jobs', icon: ListIcon },
  { to: '/office/schedule', label: 'Schedule', icon: CalendarIcon },
  { to: '/office/materials', label: 'Materials', icon: TagIcon, works: true },
  { to: '/pc/admin', label: 'Surveys & quotes', icon: ListIcon, works: true, owner: true },
  { to: '/office/invoices', label: 'Invoices', icon: FileIcon },
  { to: '/office/customers', label: 'Customers', icon: PersonIcon },
  { to: '/office/pay', label: 'Engineer pay', icon: PoundIcon, admin: true },
  { to: '/office/timesheets', label: 'Timesheets', icon: ClockIcon, admin: true },
  { to: '/office/insights', label: 'Insights', icon: SparkIcon, admin: true },
  { to: '/office/rates', label: 'Rates', icon: PoundIcon, admin: true },
  { to: '/office/team', label: 'Team', icon: UsersIcon, admin: true },
  { to: '/office/integrations', label: 'Integrations', icon: PlugIcon, admin: true },
  { to: '/office/settings', label: 'Settings', icon: GearIcon, admin: true },
  { to: '/office/divisions', label: 'Divisions', icon: LayersIcon, owner: true },
]

export default function OfficeLayout() {
  const { profile, signOut } = useAuth()
  const { division, isAll, role, isGroupOwner } = useDivision()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  const items = NAV.filter((n) => (!n.admin || role === 'admin') && (!n.owner || isGroupOwner) && (!n.works || isAll || isWorks(division?.slug)))
  const subtitle = isAll ? 'Group' : division?.name

  return (
    <div className="flex min-h-full bg-neutral-950">
      <aside className={`fixed inset-y-0 left-0 z-30 flex w-64 flex-col border-r border-white/10 bg-black transition-transform lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="border-b border-white/10 px-4 pb-4" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1rem)' }}>
          <Logo subtitle={subtitle} className="mb-3" />
          <DivisionSwitcher />
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {items.map((n) => {
            const Icon = n.icon
            return (
              <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                    isActive ? 'accent-bg text-black' : 'text-white/70 hover:bg-white/5 hover:text-white'}`}>
                <Icon width="18" height="18" />
                {n.label}
              </NavLink>
            )
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <p className="text-sm font-semibold text-white">{profile?.full_name}</p>
          <p className="accent mb-3 text-xs capitalize">{isGroupOwner ? 'Group owner' : `${role} · ${division?.name ?? ''}`}</p>
          <button onClick={() => { signOut(); navigate('/login') }}
            className="w-full rounded-lg border border-white/15 py-2 text-xs font-semibold text-white/70 hover:bg-white/5">
            Sign out
          </button>
        </div>
      </aside>

      {open && <div className="fixed inset-0 z-20 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-white/10 bg-black px-4 pb-2.5 lg:hidden"
          style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.625rem)' }}>
          <button onClick={() => setOpen(true)} className="text-white" aria-label="Menu"><MenuIcon /></button>
          <Logo subtitle={subtitle} />
          <NotificationBell />
        </header>
        <div className="hidden justify-end px-8 pt-4 lg:flex"><NotificationBell /></div>
        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8 lg:pt-2">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
