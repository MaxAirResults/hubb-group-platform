import { useCallback, useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { PcAuthProvider } from '../../context/AuthContext'
import Spinner from '../../components/Spinner'

// The surveys pages used to sit inside their own sidebar layout. Now they
// render inside the group office frame; this keeps only the shared data they
// read from the outlet context (jobs, quotes, people, audit, brain queue).
// Kept between visits so the surveys section opens instantly; the fresh load replaces it a moment later.
let lastData = null
function Data() {
  const [data, setData] = useState(lastData)
  const [loading, setLoading] = useState(!lastData)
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
    lastData = {
      jobs: jobsRes.data ?? [],
      quotesByJob,
      profilesById,
      audit: auditRes.data ?? [],
      surveyData: surveyRes.data ?? [],
      brainQueue: brainRes.data ?? [],
    }
    setData(lastData)
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])
  if (loading) return <div className="flex h-full items-center justify-center py-20"><Spinner light /></div>
  return <Outlet context={{ ...data, reload: load }} />
}

export default function PcAdminShell() {
  return <PcAuthProvider><Data /></PcAuthProvider>
}
