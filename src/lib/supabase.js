import { createClient } from '@supabase/supabase-js'

// Same shape as hubb-survey-platform/src/lib/supabase.js. The app keeps
// running on the in-browser demo store until both keys are present.
const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(url && anonKey)

export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } })
  : null
