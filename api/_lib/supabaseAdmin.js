import { createClient } from '@supabase/supabase-js'

// Service-role client for server functions (bypasses RLS). Never sent to the
// browser. Ported from hubb-survey-platform/api/_lib/supabaseAdmin.js.
export function admin() {
  return createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

// Verify the caller's access token. Returns { user, profile, memberships } or throws 401.
export async function requireUser(authHeader) {
  const token = (authHeader || '').replace(/^Bearer\s+/i, '')
  if (!token) throw Object.assign(new Error('Not authenticated'), { status: 401 })
  const sb = admin()
  const { data: { user }, error } = await sb.auth.getUser(token)
  if (error || !user) throw Object.assign(new Error('Invalid session'), { status: 401 })
  const [{ data: profile }, { data: memberships }] = await Promise.all([
    sb.from('profiles').select('id, full_name, is_group_owner').eq('id', user.id).single(),
    sb.from('division_members').select('division_id, role').eq('profile_id', user.id),
  ])
  return { user, profile, memberships: memberships || [] }
}

// Group owner, or admin of the given division.
export function canManage(caller, division_id) {
  return Boolean(caller.profile?.is_group_owner) ||
    caller.memberships.some((m) => m.division_id === division_id && m.role === 'admin')
}
