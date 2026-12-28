import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import Logo from '../../components/Logo'
import Spinner from '../../components/Spinner'
import NotificationBell from '../../components/NotificationBell'
import {
  GridIcon,
  ListIcon,
  CheckCircleIcon,
  SendIcon,
  TagIcon,
  UsersIcon,
  GearIcon,
  MenuIcon,
  CalendarIcon,
  SparkIcon,
} from '../../components/icons'

const NAV = [
  { to: '/office/surveys', end: true, label: 'Dashboard', icon: GridIcon },
  { to: '/office/surveys/queue', label: 'Action Queue', icon: SparkIcon },
  { to: '/office/surveys/assistant', label: 'Assistant', icon: SparkIcon },
  { to: '/office/surveys/pipeline', label: 'Pipeline', icon: GridIcon },
  { to: '/office/surveys/fees', label: 'Survey Fees', icon: TagIcon },
  { to: '/office/surveys/jobs', label: 'All Jobs', icon: ListIcon },
  { to: '/office/surveys/pending', label: 'Pending Approval', icon: CheckCircleIcon },
  { to: '/office/surveys/sent', label: 'Sent to Customer', icon: SendIcon },
  { to: '/office/surveys/guarantees', label: 'Guarantees', icon: CheckCircleIcon },
  { to: '/office/surveys/calendar', label: 'Team Calendar', icon: CalendarIcon },
  { to: '/office/surveys/knowledge', label: 'Knowledge Base', icon: ListIcon },
  { to: '/office/surveys/instructions', label: 'Agent Instructions', icon: SparkIcon },
  { to: '/office/surveys/pay', label: 'Surveyor Pay', icon: TagIcon, managerOnly: true },
  { to: '/office/surveys/pricing', label: 'Price list', icon: TagIcon, managerOnly: true },
  { to: '/office/surveys/settings', label: 'Settings', icon: GearIcon, managerOnly: true },
  { to: '/office', label: 'Back to HUBB Group', icon: GridIcon, group: true },
]

export default function AdminLayout() {
  const { profile, role, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false) // mobile drawer
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const [jobsRes, quotesRes, profilesRes, auditRes, surveyRes, brainRes] = await Promise.all([
      supabase.from('survey_jobs').select('*').order('created_at', { ascending: false }),
      supabase.from('quotes').select('*'),
      supabase.from('pc_profiles').select('id, full_name, role'),
      supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(12),
      supabase.from('survey_data').select('job_id, completed_at'),
      supabase.from('brain_queue').select('*').eq('status', 'pending').order('created_at', { ascending: false }),
    ])
    // A job can hold several quotes. Pick the one that best represents the job's
    // value: furthest along the workflow (sent/approved) wins, then the one with
    // an actual total (ignore empty drafts), then the newest.
    const qRank = (q) => (q.customer_response === 'accepted' ? 5 : q.sent_to_customer_at ? 4 : q.approved_at ? 3 : q.submitted_for_approval_at ? 2 : 1)
    const betterQuote = (a, b) => {
      if (qRank(a) !== qRank(b)) return qRank(a) > qRank(b) ? a : b
      const at = Number(a.total_inc_vat) || 0
      const bt = Number(b.total_inc_vat) || 0
      if (at !== bt) return at > bt ? a : b
      return new Date(a.created_at) >= new Date(b.created_at) ? a : b
    }
    const quotesByJob = {}
    for (const q of quotesRes.data ?? []) {
      const cur = quotesByJob[q.job_id]
      quotesByJob[q.job_id] = cur ? betterQuote(cur, q) : q
    }
    const profilesById = {}
    for (const p of profilesRes.data ?? []) profilesById[p.id] = p
    setData({
      jobs: jobsRes.data ?? [],
      quotesByJob,
      profilesById,
      audit: auditRes.data ?? [],
      surveyData: surveyRes.data ?? [],
      brainQueue: brainRes.data ?? [],
    })
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const items = NAV.filter((n) => !n.managerOnly || ['admin', 'owner', 'manager'].includes(role))
  const queueCount = data?.brainQueue?.length || 0

  return (
    <div className="flex min-h-full bg-neutral-950">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-64 transform border-r border-white/10 bg-brand-black transition-transform lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-full flex-col">
          <div
            className="border-b border-white/10 px-5 pb-5"
            style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1.25rem)' }}
          >
            <Logo light />
          </div>
          <nav className="flex-1 space-y-1 p-3">
            {items.map((n) => {
              const Icon = n.icon
              return (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.end}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                      isActive
                        ? 'bg-brand-yellow text-brand-black'
                        : 'text-white/70 hover:bg-white/5 hover:text-brand-white'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon />
                      <span className="flex-1">{n.label}</span>
                      {n.to === '/office/surveys/queue' && queueCount > 0 && (
                        <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-bold ${isActive ? 'bg-brand-black text-brand-yellow' : 'bg-brand-yellow text-brand-black'}`}>
                          {queueCount}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              )
            })}
          </nav>
          <div className="border-t border-white/10 p-4">
            <p className="text-sm font-semibold text-brand-white">{profile?.full_name}</p>
            <p className="mb-3 text-xs capitalize text-brand-yellow">{role}</p>
            <button
              onClick={() => signOut().then(() => navigate('/login'))}
              className="w-full rounded-lg border border-white/15 py-2 text-xs font-semibold text-white/70 hover:bg-white/5"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile overlay */}
      {open && (
        <div
          className="fixed inset-0 z-20 bg-black/60 lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex items-center justify-between gap-3 border-b border-white/10 bg-brand-black px-4 pb-2.5"
          style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.625rem)' }}
        >
          <div className="flex items-center gap-3 lg:invisible">
            <button onClick={() => setOpen(true)} className="text-brand-white lg:hidden">
              <MenuIcon />
            </button>
            <Logo light />
          </div>
          <NotificationBell jobPath={(id) => `/office/surveys/job/${id}`} />
        </header>

        <main className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex h-full items-center justify-center py-20">
              <Spinner light />
            </div>
          ) : (
            <Outlet context={{ ...data, reload: load }} />
          )}
        </main>
      </div>
    </div>
  )
}
