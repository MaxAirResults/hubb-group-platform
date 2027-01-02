// One Vercel function for the whole surveys section. The old app had one
// function per route; here /api/pc/<name> dispatches to the same handlers,
// which live under api/_pc (underscore = not deployed as functions).
import { loadPcEnv } from '../_pc/lib/env.js'

const handlers = {
  'agent-chat': () => import('../_pc/h/agent-chat.js'),
  'assist': () => import('../_pc/h/assist.js'),
  'agent-command': () => import('../_pc/h/agent-command.js'),
  'ai-draft-quote': () => import('../_pc/h/ai-draft-quote.js'),
  'convert-photo': () => import('../_pc/h/convert-photo.js'),
  'cron-brain': () => import('../_pc/h/cron-brain.js'),
  'delete-job': () => import('../_pc/h/delete-job.js'),
  'ghl-webhook': () => import('../_pc/h/ghl-webhook.js'),
  'issue-guarantee': () => import('../_pc/h/issue-guarantee.js'),
  'my-earnings': () => import('../_pc/h/my-earnings.js'),
  'push-subscribe': () => import('../_pc/h/push-subscribe.js'),
  'reconcile-bookings': () => import('../_pc/h/reconcile-bookings.js'),
  'request-report-payment': () => import('../_pc/h/request-report-payment.js'),
  'send-email': () => import('../_pc/h/send-email.js'),
  'send-quote': () => import('../_pc/h/send-quote.js'),
  'send-to-customer': () => import('../_pc/h/send-to-customer.js'),
  'send-whatsapp': () => import('../_pc/h/send-whatsapp.js'),
  'set-stage': () => import('../_pc/h/set-stage.js'),
  'close': () => import('../_pc/h/close.js'),
  'assign': () => import('../_pc/h/assign.js'),
  'crew': () => import('../_pc/h/crew.js'),
  'survey-scan': () => import('../_pc/h/survey-scan.js'),
  'follow-on': () => import('../_pc/h/follow-on.js'),
  'works-confirm': () => import('../_pc/h/works-confirm.js'),
  'works-paid': () => import('../_pc/h/works-paid.js'),
  'quote-discount': () => import('../_pc/h/quote-discount.js'),
  'stripe-webhook': () => import('../_pc/h/stripe-webhook.js'),
  'xero-callback': () => import('../_pc/h/xero-callback.js'),
  'xero-invoice': () => import('../_pc/h/xero-invoice.js'),
}

export default async function handler(req, res) {
  const name = String(req.query.name || '')
  const load = handlers[name]
  if (!load) return res.status(404).json({ error: `Unknown endpoint ${name}` })
  await loadPcEnv()
  const mod = await load()
  return mod.default(req, res)
}
