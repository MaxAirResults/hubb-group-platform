import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'

export default function EngineerProfile() {
  const { profile, user } = useAuth()
  return (
    <div className="mx-auto max-w-md px-5 pt-8">
      <h1 className="mb-5 text-2xl font-extrabold text-brand-white">Profile</h1>
      <div className="rounded-xl border border-white/10 bg-neutral-900 p-5">
        <p className="text-lg font-bold text-brand-white">{profile?.full_name}</p>
        <p className="text-sm capitalize text-brand-yellow">{profile?.role}</p>
        <p className="mt-1 text-xs text-white/40">{user?.email}</p>
      </div>
      <button onClick={() => supabase.auth.signOut()} className="mt-4 w-full rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white">Sign out</button>
    </div>
  )
}
