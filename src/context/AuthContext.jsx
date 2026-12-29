import { useContext, useEffect, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { useStore, loadAll, resetStore, startRealtime, stopRealtime } from '../data/store'
import { AuthCtx as Ctx } from './contexts'

// Live: Supabase auth (ported from hubb-survey-platform). Demo: the seed
// people. Same surface either way - `profile`, `signIn(email, password)`
// → `{ error }`, `signOut`, `resetPassword`.

const DEMO_KEY = 'hubb.demo.profile'
const readDemo = () => { try { return localStorage.getItem(DEMO_KEY) } catch { return null } }

export function AuthProvider({ children }) {
  const store = useStore()
  const { people } = store
  const [userId, setUserId] = useState(isSupabaseConfigured ? null : readDemo)
  const [loading, setLoading] = useState(isSupabaseConfigured)

  // Live: restore the session, load everything this person may see.
  useEffect(() => {
    if (!isSupabaseConfigured) return
    let active = true
    const settle = async (session) => {
      if (!active) return
      if (session?.user) { setUserId(session.user.id); await loadAll(); startRealtime() } else { setUserId(null); stopRealtime(); resetStore() }
      setLoading(false)
    }
    supabase.auth.getSession().then(({ data }) => settle(data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => settle(session))
    // Other people's changes (an engineer submitting while the office looks):
    // Changes arrive over a realtime channel (see dbStore). Coming back to the tab after a while also refreshes.
    let lastFocus = Date.now()
    const refresh = () => { if (document.visibilityState === 'visible' && Date.now() - lastFocus > 60000) { lastFocus = Date.now(); loadAll() } }
    window.addEventListener('focus', refresh)
    return () => { active = false; subscription.unsubscribe(); window.removeEventListener('focus', refresh) }
  }, [])

  const profile = people.find((p) => p.id === userId) || null

  async function signIn(email, password) {
    if (isSupabaseConfigured) {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      return { error: error ? { message: 'Email or password is wrong. Check your details and try again.' } : null }
    }
    const p = people.find((x) => x.email.toLowerCase() === String(email).toLowerCase())
    if (!p || p.password !== password) return { error: { message: 'Email or password is wrong. Check your details and try again.' } }
    setUserId(p.id); try { localStorage.setItem(DEMO_KEY, p.id) } catch { /* ignore */ }
    return { error: null }
  }

  async function resetPassword(email) {
    if (isSupabaseConfigured) {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` })
      return { error: error ? { message: error.message } : null }
    }
    return { error: null }
  }

  async function signOut() {
    if (isSupabaseConfigured) await supabase.auth.signOut()
    setUserId(null)
    try { localStorage.removeItem(DEMO_KEY); localStorage.removeItem('hubb.demo.division') } catch { /* ignore */ }
  }

  // Live and signed in but the data hasn't arrived yet: hold the shell.
  const pending = isSupabaseConfigured && (loading || (userId && !store.ready))

  return <Ctx.Provider value={{ profile, people, loading: pending, isLive: isSupabaseConfigured, signIn, signOut, resetPassword }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth needs AuthProvider')
  return ctx
}
