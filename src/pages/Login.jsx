import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { resetDemo } from '../data/store'
import Logo from '../components/Logo'
import Spinner from '../components/Spinner'

// Ported from hubb-survey-platform/src/pages/Login.jsx. Email + password,
// forgot-password mode. The only prototype addition is the demo-logins panel
// at the bottom, which goes when real accounts exist.
export default function Login() {
  useEffect(() => { document.title = 'HUBB Group · Sign in' }, [])
  const { signIn, resetPassword, people, isLive } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showDemo, setShowDemo] = useState(false)

  async function handleLogin(e) {
    e.preventDefault()
    setError(''); setBusy(true)
    const { error } = await signIn(email.trim(), password)
    setBusy(false)
    if (error) { setError(error.message); return }
    navigate('/', { replace: true })
  }

  async function handleForgot(e) {
    e.preventDefault()
    setError(''); setNotice(''); setBusy(true)
    const { error } = await resetPassword(email.trim())
    setBusy(false)
    if (error) { setError(error.message); return }
    setNotice('If that email exists, a reset link is on its way.')
  }

  const inputCls = 'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-white placeholder-white/40 outline-none focus:border-brand-yellow focus:ring-2 focus:ring-brand-yellow/40'

  return (
    <div className="flex min-h-full flex-col items-center justify-center px-6 py-10"
      style={{ background: 'radial-gradient(120% 80% at 50% -10%, #1a1a1a 0%, #000000 60%)' }}>
      <div className="w-full max-w-sm">
        <Logo subtitle="Operations" center className="mb-8" />

        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-7 shadow-2xl shadow-black/40">
          <div className="mb-6 text-center">
            <h1 className="text-xl font-extrabold tracking-tight text-white">{mode === 'login' ? 'Sign in' : 'Reset your password'}</h1>
            <p className="mt-1 text-sm text-white/50">{mode === 'login' ? 'Welcome back - sign in to continue.' : "We'll email you a reset link."}</p>
          </div>

          <form onSubmit={mode === 'login' ? handleLogin : handleForgot} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-white/70">Email</label>
              <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                className={inputCls} placeholder="you@hubbgroupltd.co.uk" />
            </div>
            {mode === 'login' && (
              <div>
                <label className="mb-1 block text-sm font-medium text-white/70">Password</label>
                <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)}
                  className={inputCls} placeholder="••••••••" />
              </div>
            )}
            {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm font-medium text-red-300">{error}</p>}
            {notice && <p className="rounded-lg bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-300">{notice}</p>}
            <button type="submit" disabled={busy}
              className="flex h-12 w-full items-center justify-center rounded-xl bg-brand-yellow text-base font-bold text-black transition hover:brightness-95 disabled:opacity-60">
              {busy ? <Spinner /> : mode === 'login' ? 'Sign in' : 'Send reset link'}
            </button>
          </form>

          <button onClick={() => { setMode(mode === 'login' ? 'forgot' : 'login'); setError(''); setNotice('') }}
            className="mt-5 block w-full text-center text-sm font-medium text-brand-yellow hover:underline">
            {mode === 'login' ? 'Forgot your password?' : '← Back to sign in'}
          </button>
        </div>

        {/* Demo mode only - gone once Supabase keys are present. */}
        {!isLive && <div className="mt-6 text-center">
          <button onClick={() => setShowDemo((v) => !v)} className="text-xs text-white/30 hover:text-white/60">
            {showDemo ? 'Hide demo logins' : 'Demo logins'}
          </button>
          {showDemo && (
            <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-left">
              {people.map((p) => (
                <button key={p.id} onClick={() => { setEmail(p.email); setPassword(p.password); setMode('login') }}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-white/5">
                  <span className="min-w-0 truncate text-xs text-white/70">{p.full_name} <span className="text-white/35">· {p.email}</span></span>
                  <span className="shrink-0 font-mono text-[11px] text-white/35">{p.password}</span>
                </button>
              ))}
              <button onClick={resetDemo} className="mt-2 w-full text-center text-[11px] text-white/30 hover:text-white/60">Reset demo data</button>
            </div>
          )}
        </div>}
      </div>
    </div>
  )
}
