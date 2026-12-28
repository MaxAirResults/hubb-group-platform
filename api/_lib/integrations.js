import { admin } from './supabaseAdmin.js'

// Per-division credentials. Read with the service key only; never leaves the
// server. One row per (division, provider) in division_integrations.
export async function integration(division_id, provider) {
  const { data } = await admin().from('division_integrations').select('*').eq('division_id', division_id).eq('provider', provider).maybeSingle()
  return data || null
}

export async function divisionBySlug(slug) {
  const { data } = await admin().from('divisions').select('*').eq('slug', slug).maybeSingle()
  return data
}

export async function saveIntegration(division_id, provider, patch) {
  const { error } = await admin().from('division_integrations').upsert({ division_id, provider, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'division_id,provider' })
  if (error) throw error
}
