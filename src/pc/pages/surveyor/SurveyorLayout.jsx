import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { flushOps } from '../../lib/pricelist'
const JOBS_KEY = 'pc.jobs.v1'
const cachedJobs = () => { try { return JSON.parse(localStorage.getItem(JOBS_KEY) || '[]') } catch { return [] } }
import { useAuth } from '../../context/AuthContext'
import { HomeIcon, ListIcon, PersonIcon, CalendarIcon, TagIcon, PhoneIcon } from '../../components/icons'
import NotificationBell from '../../components/NotificationBell'

// Mobile-first shell for the surveyor: content area + fixed bottom nav.
// Fetches the surveyor's jobs once and shares them with the tabs.
export default function SurveyorLayout() {
  useEffect(() => { document.title = 'HUBB Group · Surveyor' }, [])
  const { user } = useAuth()
  const [jobs, setJobs] = useState(cachedJobs)
  const [loading, setLoading] = useState(() => cachedJobs().length === 0)
  const [error, setError] = useState('')

  const loadJobs = useCallback(async () => {
    setError('')
    // RLS limits this to jobs assigned to the signed-in surveyor.
    const { data, error } = await supabase
      .from('survey_jobs')
      .select('*')
      .order('survey_date', { ascending: true, nullsFirst: false })
    if (error) { if (!cachedJobs().length) setError(error.message) }
    else { setJobs(data ?? []); try { localStorage.setItem(JOBS_KEY, JSON.stringify(data ?? [])) } catch { /* ignore */ } }
    setLoading(false)
  }, [])
  // Back online: send any saves made with no signal, then refresh the list.
  useEffect(() => {
    const up = async () => { try { await flushOps(supabase) } catch { /* ignore */ } loadJobs() }
    window.addEventListener('online', up)
    return () => window.removeEventListener('online', up)
  }, [loadJobs])

  useEffect(() => {
    if (user) loadJobs()
  }, [user, loadJobs])

  return (
    <div className="flex min-h-full flex-col bg-neutral-950">
      <header className="flex justify-end px-3 pt-2" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}>
        <NotificationBell jobPath={(id) => `/pc/surveyor/job/${id}`} />
      </header>
      <main className="flex-1 overflow-y-auto pb-24">
        <Outlet context={{ jobs, loading, error, reload: loadJobs }} />
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-10 border-t border-white/10 bg-brand-black"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto flex max-w-md">
          <Tab to="/pc/surveyor" end icon={<HomeIcon />} label="Today" />
          <Tab to="/pc/surveyor/jobs" icon={<ListIcon />} label="All Jobs" />
          <Tab to="/pc/surveyor/quotes" icon={<PhoneIcon />} label="Quotes" />
          <Tab to="/pc/surveyor/prices" icon={<TagIcon />} label="Prices" />
          <Tab to="/pc/surveyor/profile" icon={<PersonIcon />} label="Profile" />
        </div>
      </nav>
    </div>
  )
}

function Tab({ to, end, icon, label }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex flex-1 flex-col items-center gap-1 py-3 text-xs font-semibold transition ${
          isActive ? 'text-brand-yellow' : 'text-white/50'
        }`
      }
    >
      {icon}
      {label}
    </NavLink>
  )
}
