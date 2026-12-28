import { createClient } from '@supabase/supabase-js'

// Service-role client for server functions (bypasses RLS). Never sent to browser.
export function admin() {
  return createClient(
    process.env.VITE_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

// Verify the caller's Supabase access token — any authenticated user (surveyor
// or staff). Returns { user, profile }, or throws 401.
export async function requireUser(authHeader) {
  const token = (authHeader || '').replace(/^Bearer\s+/i, '')
  if (!token) {
    const e = new Error('Not authenticated'); e.status = 401; throw e
  }
  const sb = admin()
  const { data: { user }, error } = await sb.auth.getUser(token)
  if (error || !user) {
    const e = new Error('Invalid session'); e.status = 401; throw e
  }
  const { data: profile } = await sb.from('pc_profiles').select('id, full_name, role').eq('id', user.id).single()
  return { user, profile }
}

// Verify the caller's Supabase access token and confirm they are office staff.
// Returns the profile, or throws.
export async function requireStaff(authHeader) {
  const token = (authHeader || '').replace(/^Bearer\s+/i, '')
  if (!token) {
    const e = new Error('Not authenticated'); e.status = 401; throw e
  }
  const sb = admin()
  const { data: { user }, error } = await sb.auth.getUser(token)
  if (error || !user) {
    const e = new Error('Invalid session'); e.status = 401; throw e
  }
  const { data: profile } = await sb.from('pc_profiles').select('id, full_name, role').eq('id', user.id).single()
  if (!profile || !['admin', 'owner', 'manager'].includes(profile.role)) {
    const e = new Error('Not authorised'); e.status = 403; throw e
  }
  return profile
}
