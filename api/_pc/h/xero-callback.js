import crypto from 'node:crypto'
import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { authorizeUrl, exchangeCode, status, isConfigured } from '../lib/xero.js'

export const maxDuration = 30

// XERO OAUTH endpoint. One function, three jobs (selected by query):
//   ?action=connect  -> 302 redirect the office user to Xero's consent screen
//   ?action=status   -> JSON connection status (+ the connect URL) for Settings
//   (bare, with ?code=…) -> Xero's redirect back: exchange code, store tokens
// The bare path (no query) is what is registered as the redirect URI, so Xero
// appends ?code=&state= to it; our own calls add ?action=.
export default async function handler(req, res) {
  const action = req.query.action
  const code = req.query.code

  // ── Status (authenticated — used by the Settings page) ──
  if (action === 'status') {
    try { await requireStaff(req.headers.authorization) }
    catch (e) { return res.status(e.status || 401).json({ error: e.message }) }
    try {
      const s = await status()
      return res.status(200).json({ ...s, connectUrl: isConfigured() ? 'begin' : null })
    } catch (e) {
      return res.status(500).json({ error: e.message })
    }
  }

  // ── Connect: send the browser to Xero's consent screen ──
  if (action === 'connect' || action === 'begin') {
    if (!isConfigured()) return res.status(503).json({ error: 'Xero is not configured yet.' })
    // Office only. The state is remembered so the callback can prove the sign-in started here.
    try { await requireStaff(req.headers.authorization) } catch (e) { return res.status(e.status || 401).json({ error: 'Sign in as office staff to connect Xero.' }) }
    const state = crypto.randomUUID()
    await admin().from('app_integrations').upsert({ provider: 'xero_oauth_state', meta: { state, expires: Date.now() + 10 * 60 * 1000 } }, { onConflict: 'provider' })
    return res.status(200).json({ url: authorizeUrl(state) })
  }

  // ── Callback from Xero: exchange the code, store tokens, bounce to Settings ──
  if (code) {
    try {
      const sb = admin()
      const { data: st } = await sb.from('app_integrations').select('meta').eq('provider', 'xero_oauth_state').maybeSingle()
      if (!st?.meta?.state || st.meta.state !== req.query.state || Number(st.meta.expires || 0) < Date.now()) return res.redirect(302, '/office/surveys/settings?xero=error&msg=' + encodeURIComponent('That Xero sign-in did not start from this app. Try Connect again.'))
      await sb.from('app_integrations').delete().eq('provider', 'xero_oauth_state')
      // Best-effort: attribute the connection to whoever is currently the owner.
      const { data: owner } = await sb.from('pc_profiles').select('id').eq('role', 'owner').limit(1).maybeSingle()
      const { tenantName } = await exchangeCode(code, owner?.id || null)
      const q = tenantName ? `connected&org=${encodeURIComponent(tenantName)}` : 'connected'
      return res.redirect(302, `/office/surveys/settings?xero=${q}`)
    } catch (e) {
      return res.redirect(302, `/office/surveys/settings?xero=error&msg=${encodeURIComponent(e.message.slice(0, 120))}`)
    }
  }

  return res.status(400).send('Missing action or code.')
}
