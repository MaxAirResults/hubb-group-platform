import { useState } from 'react'
import { useOutletContext, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import JobCard from '../../components/JobCard'
import Spinner from '../../components/Spinner'

// Local YYYY-MM-DD (matches the date stored in survey_jobs.survey_date).
function todayStr() {
  const d = new Date()
  const tz = d.getTimezoneOffset() * 60000
  return new Date(d - tz).toISOString().slice(0, 10)
}

export default function Today() {
  const { jobs, loading, error } = useOutletContext()
  const { profile, user } = useAuth()
  const navigate = useNavigate()
  const [newQuote, setNewQuote] = useState(false)
  const today = todayStr()
  const todaysJobs = jobs.filter((j) => j.survey_date === today)

  const niceDate = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <div className="mx-auto max-w-md px-5 pt-8">
      <p className="text-sm font-medium text-brand-yellow">{niceDate}</p>
      <h1 className="mb-4 text-2xl font-extrabold text-brand-white">
        Hi {profile?.full_name?.split(' ')[0] || 'there'} 👋
      </h1>
      <button onClick={() => setNewQuote(true)} className="mb-6 w-full rounded-xl border border-brand-yellow/50 bg-brand-yellow/10 py-3 text-sm font-bold text-brand-yellow active:bg-brand-yellow/20">
        + Quote for a customer not on my list
      </button>
      {newQuote && <NewCustomer userId={user?.id} onClose={() => setNewQuote(false)} onCreated={(j) => navigate(`/pc/surveyor/job/${j.id}/quote-v2/new`)} />}

      {loading ? (
        <div className="flex justify-center pt-10">
          <Spinner light />
        </div>
      ) : error ? (
        <ErrorBox error={error} />
      ) : todaysJobs.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          <p className="mb-3 text-sm font-semibold text-white/50">
            {todaysJobs.length} survey{todaysJobs.length > 1 ? 's' : ''} today
          </p>
          <div className="space-y-3">
            {todaysJobs.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center">
      <p className="text-base font-semibold text-brand-white">No surveys today</p>
      <p className="mt-1 text-sm text-white/50">
        Jobs assigned for today will appear here.
      </p>
    </div>
  )
}

function ErrorBox({ error }) {
  return (
    <div className="rounded-xl border border-status-declined/30 bg-status-declined/10 p-5 text-center text-sm font-medium text-status-declined">
      Couldn’t load jobs: {error}
    </div>
  )
}


// A customer David meets who was never booked through the office: open a job
// for them (a free survey, done today, assigned to him) and go straight to the quote.
function NewCustomer({ userId, onClose, onCreated }) {
  const [f, setF] = useState({ customer_name: '', customer_phone: '', customer_email: '', property_address: '', property_postcode: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const cls = 'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-brand-white outline-none focus:border-brand-yellow'
  async function create() {
    setBusy(true); setErr('')
    let start = 300
    try { const { data: num } = await supabase.rpc('generate_job_number'); const m = String(num || '').match(/(\d+)\s*$/); if (m) start = Math.max(300, parseInt(m[1], 10)) } catch { /* fall back */ }
    const year = new Date().getFullYear()
    for (let n = start; n < start + 200; n++) {
      const { data, error } = await supabase.from('survey_jobs').insert({
        ...f, job_number: `SRV-${year}-${String(n).padStart(4, '0')}`, status: 'survey_complete', pipeline_stage: 'surveyed', survey_type: 'free',
        survey_date: todayStr(), assigned_surveyor_id: userId, created_by: userId,
      }).select('id').single()
      if (!error) { onCreated(data); return }
      if (!/duplicate|unique/i.test(error.message)) { setErr(error.message); break }
    }
    setBusy(false)
  }
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/70" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-2xl border-t border-white/15 bg-neutral-900 p-5" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1.25rem)' }} onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-3 text-lg font-bold text-brand-white">New customer</h2>
        <div className="space-y-3">
          <input autoFocus value={f.customer_name} onChange={set('customer_name')} placeholder="Name" className={cls} />
          <input value={f.customer_phone} onChange={set('customer_phone')} placeholder="Phone" inputMode="tel" className={cls} />
          <input value={f.customer_email} onChange={set('customer_email')} placeholder="Email (for the quote)" inputMode="email" className={cls} />
          <input value={f.property_address} onChange={set('property_address')} placeholder="Address" className={cls} />
          <input value={f.property_postcode} onChange={set('property_postcode')} placeholder="Postcode" className={cls} />
          {err && <p className="text-sm text-status-declined">{err}</p>}
          <button disabled={busy || !f.customer_name.trim() || !f.property_address.trim()} onClick={create} className="w-full rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-40">{busy ? 'Opening…' : 'Start the quote'}</button>
        </div>
      </div>
    </div>
  )
}
