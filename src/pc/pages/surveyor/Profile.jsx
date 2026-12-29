import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { formatGBP } from '../../lib/money'
import Logo from '../../components/Logo'

export default function Profile() {
  const { profile, signOut } = useAuth()
  const [earn, setEarn] = useState(null)
  const [earnErr, setEarnErr] = useState(false)

  useEffect(() => {
    let on = true
    ;(async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession()
        const r = await fetch('/api/pc/my-earnings', { headers: { Authorization: `Bearer ${session?.access_token || ''}` } })
        if (!r.ok) throw new Error()
        if (on) setEarn(await r.json())
      } catch {
        if (on) setEarnErr(true)
      }
    })()
    return () => { on = false }
  }, [])

  return (
    <div className="mx-auto max-w-md px-5 pt-8">
      <h1 className="mb-6 text-2xl font-extrabold text-brand-white">Profile</h1>
      <Link to="/pc/surveyor/calendar" className="mt-3 block rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm font-semibold text-brand-white">My availability calendar →</Link>

      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-brand-yellow text-2xl font-extrabold text-brand-black">
          {profile?.full_name?.[0]?.toUpperCase() || '?'}
        </div>
        <p className="text-lg font-bold text-brand-white">{profile?.full_name}</p>
        <p className="text-sm capitalize text-brand-yellow">{profile?.role}</p>

        <dl className="mt-5 space-y-3 border-t border-white/10 pt-5 text-sm">
          <Row label="Email" value={profile?.email} />
          {profile?.phone && <Row label="Phone" value={profile.phone} />}
        </dl>
      </div>

      {profile?.role === 'surveyor' && !earnErr && (
        <div className="mt-6 rounded-xl border border-white/10 bg-white/5 p-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-white/50">
            My earnings · {earn?.month || 'this month'}
          </h2>
          {!earn ? (
            <p className="mt-3 text-sm text-white/40">Loading…</p>
          ) : (
            <>
              <dl className="mt-4 space-y-3 text-sm">
                <Row label={`Surveys (${earn.surveys})`} value={formatGBP(earn.surveyPay)} />
                <Row label="Commission" value={formatGBP(earn.commission)} />
              </dl>
              <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4">
                <span className="text-sm font-semibold text-white/70">Total this month</span>
                <span className="text-xl font-extrabold text-brand-yellow">{formatGBP(earn.total)}</span>
              </div>
            </>
          )}
          <p className="mt-3 text-xs text-white/40">Month to date. Surveys are paid fortnightly, commission monthly.</p>
        </div>
      )}

      <button
        onClick={signOut}
        className="mt-6 w-full rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white transition hover:bg-white/10"
      >
        Sign out
      </button>

      <div className="mt-10 flex justify-center opacity-40">
        <Logo light />
      </div>
    </div>
  )
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-white/50">{label}</dt>
      <dd className="text-right font-medium text-brand-white">{value}</dd>
    </div>
  )
}
