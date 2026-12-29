import Stripe from 'stripe'
import { admin } from '../lib/supabaseAdmin.js'

// Cutover helpers, run with the cron secret. Nothing here needs a dashboard login:
//   ?action=status                     which secrets are present (names only) and row counts
//   ?action=stripe-webhooks[&apply=1]  list Stripe webhook endpoints; with apply, add one for this
//                                      app (cloning the old endpoint's events) and disable the old
export default async function handler(req, res) {
  const ok = process.env.CRON_SECRET && (req.query?.secret === process.env.CRON_SECRET || req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`)
  if (!ok) return res.status(401).json({ error: 'Not authorised' })
  const action = req.query?.action || 'status'
  const here = `https://${req.headers.host}`
  try {
    if (action === 'ghl-mirror') {
      // Backfill: ?dry=1 lists what would move; ?create=1 also makes cards for jobs with none.
      const { mirrorRecent } = await import('../lib/ghlMirror.js')
      const results = await mirrorRecent({ dry: req.query.dry === '1', create: req.query.create === '1' })
      const summary = {}
      for (const r of results) for (const c of r.changes || []) summary[c.split(' → ')[0].split(' + ')[0]] = (summary[c.split(' → ')[0].split(' + ')[0]] || 0) + 1
      return res.status(200).json({ count: results.length, changed: results.filter((r) => r.changes?.length).length, skipped: results.filter((r) => r.skipped).length, summary, results })
    }
    if (action === 'status') {
      const names = ['STRIPE_SECRET_KEY', 'STRIPE_SURVEY_PRICE_ID', 'XERO_CLIENT_ID', 'XERO_CLIENT_SECRET', 'XERO_REDIRECT_URI', 'XERO_PAYMENT_ACCOUNT', 'ANTHROPIC_API_KEY', 'GHL_PC_TOKEN', 'GHL_PC_LOCATION_ID', 'PC_GHL_WEBHOOK_SECRET', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'AGENT_CMD_SECRET']
      const env = Object.fromEntries(names.map((n) => [n, process.env[n] ? (process.env[n] === '[SENSITIVE]' ? 'PLACEHOLDER' : 'set') : 'missing']))
      const sb = admin()
      const count = async (t) => (await sb.from(t).select('id', { count: 'exact', head: true })).count
      return res.status(200).json({ env, rows: { survey_jobs: await count('survey_jobs'), quotes: await count('quotes'), survey_photos: await count('survey_photos') } })
    }
    if (action === 'stripe-webhooks') {
      if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY === '[SENSITIVE]') return res.status(400).json({ error: 'STRIPE_SECRET_KEY is not set yet' })
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
      const list = (await stripe.webhookEndpoints.list({ limit: 50 })).data
      const mine = `${here}/api/pc/stripe-webhook`
      const old = list.filter((w) => /hubb-survey/.test(w.url))
      const existing = list.find((w) => w.url === mine)
      const report = { endpoints: list.map((w) => ({ id: w.id, url: w.url, status: w.status, events: w.enabled_events })), applied: false }
      if (req.query?.apply === '1') {
        const events = old[0]?.enabled_events?.length ? old[0].enabled_events : ['checkout.session.completed']
        if (!existing) { const w = await stripe.webhookEndpoints.create({ url: mine, enabled_events: events, description: 'HUBB Group platform (surveys)' }); report.created = w.id }
        for (const w of old) if (w.status === 'enabled') { await stripe.webhookEndpoints.update(w.id, { disabled: true }); report.disabled = [...(report.disabled || []), w.id] }
        report.applied = true
      }
      return res.status(200).json(report)
    }
    if (action === 'stripe-price') {
      // find the survey-fee price (£399) so STRIPE_SURVEY_PRICE_ID can be set
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
      const prices = (await stripe.prices.list({ limit: 100, active: true, expand: ['data.product'] })).data
      return res.status(200).json({ prices: prices.map((p) => ({ id: p.id, amount: p.unit_amount, currency: p.currency, product: p.product?.name, created: new Date(p.created * 1000).toISOString().slice(0, 10) })) })
    }
    if (action === 'stripe-replay') {
      // Payments completed in the last N hours (default 48) that the webhook may have missed during
      // the switch: feed each completed session to the same handler the webhook uses.
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
      const since = Math.floor(Date.now() / 1000) - Number(req.query.hours || 48) * 3600
      const sessions = (await stripe.checkout.sessions.list({ limit: 100, created: { gte: since } })).data.filter((s) => s.payment_status === 'paid')
      const { default: webhook } = await import('./stripe-webhook.js')
      const results = []
      for (const s of sessions) {
        let out = null
        const fake = { status: (c) => ({ json: (j) => { out = { code: c, ...j } } }) }
        try { await webhook({ method: 'POST', body: { type: 'checkout.session.completed', data: { object: { id: s.id } } } }, fake) } catch (e) { out = { error: e.message } }
        results.push({ session: s.id, amount: s.amount_total, result: out })
      }
      return res.status(200).json({ checked: sessions.length, results })
    }
    if (action === 'assist-test') {
      // Ask the app-wide assistant one question as a system user, to prove the key and the tools work.
      const { askAssistant } = await import('../../_lib/assistantGroup.js')
      const sb = admin()
      const { data: pc } = await sb.from('divisions').select('id').eq('slug', 'property_care').single()
      const out = await askAssistant({ text: String(req.query.q || "What's on today?"), userId: 'cutover-test', who: 'the system check', divisionIds: null, divisionName: null, pcDivisionId: pc?.id || null, reset: true })
      return res.status(200).json(out)
    }
    if (action === 'todo-test') {
      const { computeTodo } = await import('../../_lib/todo.js')
      const items = await computeTodo(admin(), {})
      const by = {}; for (const i of items) by[i.kind] = (by[i.kind] || 0) + 1
      const sev = {}; for (const i of items) sev[i.severity] = (sev[i.severity] || 0) + 1
      return res.status(200).json({ total: items.length, by_kind: by, by_severity: sev, value: items.reduce((t, i) => t + (i.value || 0), 0), sample: items.slice(0, 8).map((i) => `${i.severity} | ${i.title} | ${i.customer} | due ${i.due}`) })
    }
    return res.status(400).json({ error: 'Unknown action' })
  } catch (e) { return res.status(500).json({ error: e.message }) }
}
