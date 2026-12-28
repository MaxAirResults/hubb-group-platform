import { createContext, useContext, useEffect, useState } from 'react'
import { useAuth as useGroupAuth } from '../../context/AuthContext'
import { useStore } from '../../data/store'
import { roleIn } from '../../data/queries'
import { supabase } from '../lib/supabase'

// Adapter: the surveys section was written against its own AuthContext
// ({ user, profile, role, session, signOut... }). This derives the same
// surface from the group app's auth + Property Care division membership,
// so the ported pages run unchanged. Role names map 1:1 (admin, manager,
// surveyor, engineer); a group owner is 'owner' here, as in the old app.

const Ctx = createContext(null)
export const PC_SLUG = 'property_care'

export function PcAuthProvider({ children }) {
  const g = useGroupAuth()
  const s = useStore()
  const [session, setSession] = useState(null)
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, sess) => setSession(sess))
    return () => subscription.unsubscribe()
  }, [])
  const pc = s.divisions.find((d) => d.slug === PC_SLUG)
  const p = g.profile
  const role = !p ? null : p.is_group_owner ? 'owner' : (pc ? roleIn(s, p, pc.id) : null)
  const profile = p ? { ...p, role, qualifications: p.qualifications ?? null } : null
  const value = {
    session,
    user: p ? { id: p.id, email: p.email } : null,
    profile,
    role,
    loading: g.loading,
    signIn: g.signIn,
    signOut: g.signOut,
    resetPassword: g.resetPassword,
    pcDivisionId: pc?.id || null,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth must be used within PcAuthProvider')
  return ctx
}
