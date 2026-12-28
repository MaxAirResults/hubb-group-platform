import { admin } from './supabaseAdmin.js'

// The ported code reads Gmail settings from process.env. In this app the
// Property Care mailbox is connected on the Integrations page and stored in
// division_integrations, so load it into the environment per request. Also
// drops any variable whose value is the literal '[SENSITIVE]' placeholder
// (a bad copy between Vercel projects), so "is X configured" checks stay honest.
let loaded = false
export async function loadPcEnv() {
  for (const k of Object.keys(process.env)) if (process.env[k] === '[SENSITIVE]') delete process.env[k]
  if (loaded && process.env.GMAIL_APP_PASSWORD) return
  if (!process.env.GMAIL_APP_PASSWORD) {
    try {
      const sb = admin()
      const { data: d } = await sb.from('divisions').select('id').eq('slug', 'property_care').single()
      const { data: row } = await sb.from('division_integrations').select('secret, external_id, config').eq('division_id', d.id).eq('provider', 'email').maybeSingle()
      const user = row?.external_id || row?.config?.user
      const pass = row?.secret || row?.config?.password
      if (user && pass) { process.env.GMAIL_USER = user; process.env.GMAIL_APP_PASSWORD = pass }
    } catch { /* leave unset: callers report "email not connected" */ }
  }
  loaded = true
}
