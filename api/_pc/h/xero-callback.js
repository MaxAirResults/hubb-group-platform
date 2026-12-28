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
      return res.status(200).json({ ...s, connectUrl: isConfigured() ? '/api/pc/xero-callback?action=connect' : null })
    } catch (e) {
      return res.status(500).json({ error: e.message })
    }
  }

  // ── Connect: send the browser to Xero's consent screen ──
  if (action === 'connect') {
    if (!isConfigured()) return res.status(503).send('Xero is not configured yet.')
    const state = Math.random().toString(36).slice(2)
    return res.redirect(302, authorizeUrl(state))
  }

  // ── Callback from Xero: exchange the code, store tokens, bounce to Settings ──
  if (code) {
    try {
      const sb = admin()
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
