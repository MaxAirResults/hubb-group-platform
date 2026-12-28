import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { HomeIcon, ListIcon, PersonIcon } from '../../components/icons'
import NotificationBell from '../../components/NotificationBell'

// Mobile shell for the works engineer. RLS limits the jobs to those assigned to
// the signed-in engineer (assigned_engineer_id).
export default function EngineerLayout() {
  const { user } = useAuth()
  const [jobs, setJobs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadJobs = useCallback(async () => {
    setError('')
    const { data, error } = await supabase
      .from('survey_jobs')
      .select('*')
      .order('works_start_date', { ascending: true, nullsFirst: false })
    if (error) setError(error.message)
    setJobs((data ?? []).filter((j) => j.assigned_engineer_id === user?.id))
    setLoading(false)
  }, [user])

  useEffect(() => { if (user) loadJobs() }, [user, loadJobs])

  return (
    <div className="flex min-h-full flex-col bg-neutral-950">
      <header className="flex justify-end px-3 pt-2" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}>
        <NotificationBell jobPath={(id) => `/pc/engineer/job/${id}`} />
      </header>
      <main className="flex-1 overflow-y-auto pb-24">
        <Outlet context={{ jobs, loading, error, reload: loadJobs }} />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-white/10 bg-brand-black" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="mx-auto flex max-w-md">
          <Tab to="/pc/engineer" end icon={<HomeIcon />} label="Today" />
          <Tab to="/pc/engineer/jobs" icon={<ListIcon />} label="My Jobs" />
          <Tab to="/pc/engineer/profile" icon={<PersonIcon />} label="Profile" />
        </div>
      </nav>
    </div>
  )
}

function Tab({ to, end, icon, label }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `flex flex-1 flex-col items-center gap-1 py-3 text-xs font-semibold transition ${isActive ? 'text-brand-yellow' : 'text-white/50'}`}>
      {icon}{label}
    </NavLink>
  )
}
