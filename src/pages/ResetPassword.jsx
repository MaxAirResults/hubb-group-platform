import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import Logo from '../components/Logo'
import Spinner from '../components/Spinner'

// Landing page for the "Forgot your password?" email. Supabase puts the
// recovery session in the URL; we just ask for the new password.
export default function ResetPassword() {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    if (password.length < 8) { setError('Use at least 8 characters.'); return }
    setBusy(true); setError('')
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) { setError(error.message); return }
    navigate('/', { replace: true })
  }

  return (
    <div className="flex min-h-full flex-col items-center justify-center px-6" style={{ background: 'radial-gradient(120% 80% at 50% -10%, #1a1a1a 0%, #000000 60%)' }}>
      <div className="w-full max-w-sm">
        <Logo subtitle="Operations" center className="mb-8" />
        <form onSubmit={submit} className="rounded-2xl border border-white/10 bg-white/[0.04] p-7 shadow-2xl shadow-black/40">
          <h1 className="mb-1 text-center text-xl font-extrabold text-white">Choose a new password</h1>
          <p className="mb-5 text-center text-sm text-white/50">At least 8 characters.</p>
          <input type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)}
            className="mb-4 w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-white placeholder-white/40 outline-none focus:border-brand-yellow focus:ring-2 focus:ring-brand-yellow/40" placeholder="New password" />
          {error && <p className="mb-4 rounded-lg bg-red-500/15 px-3 py-2 text-sm font-medium text-red-300">{error}</p>}
          <button type="submit" disabled={busy} className="flex h-12 w-full items-center justify-center rounded-xl bg-brand-yellow text-base font-bold text-black hover:brightness-95 disabled:opacity-60">
            {busy ? <Spinner /> : 'Save and sign in'}
          </button>
        </form>
      </div>
    </div>
  )
}
