import Anthropic from '@anthropic-ai/sdk'
import { admin } from './supabaseAdmin.js'
import { sendBrandedEmail } from './email.js'
import { sendMessage, findOrCreateContact, ghl } from './ghl.js'
import { syncJobOpportunity } from './opportunity.js'
import { raiseWorksInvoice, raiseCustomInvoice } from './invoicing.js'
import { syncContactCard } from './xero.js'
import { reviseQuote } from './quotes.js'
import { requestSurveyPayment } from './surveyPayment.js'
import { searchInbox } from './gmail.js'
import { draftCustomerMessage, draftReplyIfNeeded } from './aiDraft.js'
import { coreFacts, getKnowledge, formatKnowledge } from './knowledge.js'
import { agentRules, directiveIndex, lookupDirective, formatDirectives } from './directives.js'
import { PIPELINE_LABEL, PIPELINE } from '../../../src/pc/lib/pipeline.js'
import { buildWorksBooking } from '../../../src/pc/lib/bookingEmail.js'

const GHL_BASE = 'https://services.leadconnectorhq.com'
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const gbp = (n) => `£${(Number(n) || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// The standard works booking confirmation lives in src/lib/bookingEmail.js so
// the office email composer and this agent/WhatsApp channel share one template.
export { buildWorksBooking }

async function ownerThread(contactId) {
  try {
    const H = { Authorization: `Bearer ${process.env.GHL_PC_TOKEN}`, Version: '2021-04-15', Accept: 'application/json' }
    const s = await (await fetch(`${GHL_BASE}/conversations/search?locationId=${process.env.GHL_PC_LOCATION_ID}&contactId=${contactId}`, { headers: H })).json()
    const c = s?.conversations?.[0]; if (!c) return []
    const m = await (await fetch(`${GHL_BASE}/conversations/${c.id}/messages?limit=12`, { headers: H })).json()
    return (m?.messages?.messages || m?.messages || []).map((x) => ({ dir: x.direction, body: (x.body || '').trim() })).filter((x) => x.body).reverse()
  } catch { return [] }
}

const sb = () => admin()

// Free-form WhatsApp only delivers inside Meta's 24-hour window (i.e. the
// customer messaged us in the last 24h). Outside it, GHL accepts the send but it
// fails to deliver, so check before sending and never pretend it went.
async function whatsAppWindowOpen(contactId) {
  try {
    if (!contactId) return false
    const H = { Authorization: `Bearer ${process.env.GHL_PC_TOKEN}`, Version: '2021-04-15', Accept: 'application/json' }
    const s = await (await fetch(`${GHL_BASE}/conversations/search?locationId=${process.env.GHL_PC_LOCATION_ID}&contactId=${contactId}`, { headers: H })).json()
    const c = s?.conversations?.[0]; if (!c) return false
    const m = await (await fetch(`${GHL_BASE}/conversations/${c.id}/messages?limit=15`, { headers: H })).json()
    const inbound = (m?.messages?.messages || m?.messages || []).find((x) => x.direction === 'inbound')
    if (!inbound?.dateAdded) return false
    const ts = /^\d+$/.test(String(inbound.dateAdded)) ? Number(inbound.dateAdded) : new Date(inbound.dateAdded).getTime()
    return (Date.now() - ts) < 24 * 3600 * 1000
  } catch { return false }
}

// Find the job Max means. Accepts a job number (SRV-2026-0312), an email, or a
// name in any form: "Niel", "niel smith", "Mrs Smith", a misspelling. Scores
// every candidate, prefers live jobs and recent ones, and only asks back when
// two DIFFERENT customers are genuinely close. Exported for the eval suite.
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9@\s]/g, ' ').replace(/\s+/g, ' ').trim()
function nameScore(qTokens, name) {
  const nTokens = norm(name).split(' ').filter(Boolean)
  if (!nTokens.length || !qTokens.length) return 0
  const full = qTokens.join(' ')
  if (nTokens.join(' ') === full) return 100
  let score = 0
  for (const q of qTokens) {
    if (/^(mr|mrs|ms|miss|dr|and|the)$/.test(q)) continue
    let best = 0
    for (const n of nTokens) {
      if (n === q) best = Math.max(best, 30)
      else if (n.startsWith(q) || q.startsWith(n)) best = Math.max(best, 22)
      else if (n.length >= 3 && q.length >= 3 && editDistance(n, q) <= 1) best = Math.max(best, 18)
      else if (n.length > 4 && q.length > 4 && editDistance(n, q) <= 2) best = Math.max(best, 12)
    }
    if (!best) return 0 // every meaningful query token must land somewhere
    score += best
  }
  return score
}
function editDistance(a, b) {
  const m = a.length, n = b.length
  let prev = Array.from({ length: n + 1 }, (_, j) => j), prev2 = prev
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      // Transposition (niel/neil) counts as one edit.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1)
    }
    prev2 = prev; prev = cur
  }
  return prev[n]
}
export function rankJobs(query, jobs) {
  const q = norm(query)
  const qTokens = q.split(' ').filter(Boolean)
  const scored = jobs.map((j) => {
    let score = 0
    if (j.job_number && norm(j.job_number) === q) score = 200
    else if (j.customer_email && norm(j.customer_email) === q) score = 200
    else score = nameScore(qTokens, j.customer_name)
    if (!score) return null
    const live = !['cancelled', 'lost', 'declined'].includes(j.pipeline_stage) && j.status !== 'cancelled'
    if (live) score += 4
    const age = j.updated_at ? (Date.now() - new Date(j.updated_at).getTime()) / 86400000 : 999
    if (age < 30) score += 3; else if (age < 120) score += 1
    return { job: j, score }
  }).filter(Boolean).sort((a, b) => b.score - a.score)
  return scored
}
async function resolveJob(query) {
  const q = String(query || '').trim()
  if (!q) return { error: 'Which customer do you mean?' }
  const db = admin()
  let data = []
  if (/^srv-\d{4}-\d+$/i.test(q)) ({ data } = await db.from('survey_jobs').select('*').ilike('job_number', q).limit(2))
  else if (q.includes('@')) ({ data } = await db.from('survey_jobs').select('*').ilike('customer_email', q).limit(5))
  else {
    const tokens = norm(q).split(' ').filter((t) => t.length > 1 && !/^(mr|mrs|ms|miss|dr|and|the)$/.test(t))
    if (!tokens.length) return { error: `I could not make out a customer name in "${q}".` }
    // Pull anyone whose name shares a token (or a 4-char prefix, to survive typos), then score locally.
    const ors = tokens.flatMap((t) => [`customer_name.ilike.%${t}%`, `customer_name.ilike.%${t.slice(0, 4)}%`, ...(t.length >= 4 ? [`customer_name.ilike.%${t[0]}%${t[t.length - 1]}%`] : [])])
    ;({ data } = await db.from('survey_jobs').select('*').or(ors.join(',')).limit(60))
  }
  const ranked = rankJobs(q, data || [])
  if (!ranked.length) return { error: `No customer found matching "${q}". Check the spelling, or give me their job number or email.` }
  const top = ranked[0]
  const rivals = ranked.filter((r) => r !== top && norm(r.job.customer_name) !== norm(top.job.customer_name) && r.score >= top.score - 8)
  if (rivals.length) {
    const opts = [top, ...rivals].slice(0, 4).map((r) => `${r.job.customer_name} (${r.job.job_number}${r.job.property_postcode && r.job.property_postcode !== 'TBC' ? ', ' + r.job.property_postcode : ''})`)
    return { error: `More than one customer could be "${q}": ${opts.join('; ')}. Which one?` }
  }
  return { job: top.job }
}

// The queue as the office sees it: every pending item, oldest first. All the
// queue tools share this ordering so "number 3" means the same thing across
// list/show/revise/snooze/dismiss/send within a conversation.
export async function queueItems() {
  const db = admin()
  const { data: items } = await db.from('brain_queue').select('*').eq('status', 'pending').order('created_at', { ascending: true })
  const ids = [...new Set((items || []).map((i) => i.job_id))]
  const { data: jobs } = await db.from('survey_jobs').select('id, customer_name, customer_email, ghl_contact_id').in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
  const jobById = Object.fromEntries((jobs || []).map((j) => [j.id, j]))
  return { items: items || [], jobById }
}

async function resolveSurveyor(name) {
  if (!name) return { id: null }
  const { data } = await admin().from('pc_profiles').select('id, full_name').eq('role', 'surveyor').ilike('full_name', `%${name}%`).limit(2)
  if (!data?.length) return { error: `No surveyor found matching "${name}".` }
  if (data.length > 1) return { error: `More than one surveyor matches "${name}" (${data.map((p) => p.full_name).join(', ')}).` }
  return { id: data[0].id, name: data[0].full_name }
}

// Create a brand-new job/enquiry in the app. Reuses the ghl-webhook number
// allocation (service role sees all rows → correct max, retries on clash).
// property_address/postcode are NOT NULL in the schema, so default to 'TBC'
// when a phone enquiry hasn't given them yet — the office fills them in later.
async function createJob({ name, email, phone, address, postcode, notes, survey_date, survey_time, surveyorId, stage }) {
  const sbx = admin()
  const NUMBER_START = 300
  const year = new Date().getFullYear()
  const { data: rows } = await sbx.from('survey_jobs').select('job_number').like('job_number', `SRV-${year}-%`)
  let n = 1 + (rows || []).reduce((m, r) => { const mm = String(r.job_number).match(/(\d+)\s*$/); return mm ? Math.max(m, parseInt(mm[1], 10)) : m }, 0)
  if (n < NUMBER_START) n = NUMBER_START
  let job = null
  for (let attempt = 0; attempt < 50 && !job; attempt++, n++) {
    const { data: created, error } = await sbx.from('survey_jobs').insert({
      job_number: `SRV-${year}-${String(n).padStart(4, '0')}`,
      status: 'booked',
      assigned_surveyor_id: surveyorId || null,
      customer_name: name, customer_email: email || null, customer_phone: phone || null,
      property_address: address || 'TBC', property_postcode: postcode || 'TBC',
      survey_date: survey_date || null, survey_time: survey_time || null,
      notes: notes || null,
      pipeline_stage: stage || null,
    }).select().single()
    if (!error) { job = created; break }
    if (!/duplicate|unique/i.test(error.message)) throw error
  }
  if (!job) throw new Error('Could not allocate a job number')
  // Mirror the contact into GHL so it shows in their Contacts and becomes
  // reachable by WhatsApp/SMS. Never let a GHL hiccup lose the local job.
  if (email || phone) {
    try {
      const [firstName, ...rest] = String(name || '').trim().split(/\s+/)
      const contactId = await findOrCreateContact({ phone: phone || undefined, email: email || undefined, firstName, lastName: rest.join(' ') || undefined })
      if (contactId) { await sbx.from('survey_jobs').update({ ghl_contact_id: contactId }).eq('id', job.id); job.ghl_contact_id = contactId }
    } catch { /* GHL unavailable — job still created locally, contact can sync later */ }
  }
  // Put the job on the HUBB INBOUND SURVEY pipeline at New Lead (or Survey
  // Booked if it was created already booked). Never blocks local creation.
  await syncJobOpportunity(job, stage ? stage : 'newLead')
  return job
}

// ── Tools the assistant can use ───────────────────────────────────────────────
export const TOOLS = [
  { name: 'list_pending', description: 'List everything currently waiting in the action queue, numbered oldest first. Each line shows the customer, the channel, and a short preview. Use the numbers with show_queued, revise_queued, snooze_queued, dismiss_queued and send_queued_replies.', input_schema: { type: 'object', properties: {}, required: [] } },
  { name: 'show_queued', description: 'Show the FULL detail of one queued item by its number: the customer, channel, why it surfaced, the customer message it is replying to, and the complete draft (subject + body). Use this when Max wants to read or check a drafted message before sending.', input_schema: { type: 'object', properties: { number: { type: 'integer' } }, required: ['number'] } },
  { name: 'revise_queued', description: 'Change a queued draft before it goes out. Either give the exact replacement text (new_body, and new_subject for emails), or give an instruction and I will redraft it (for example "push harder for the booking", "mention the survey fee is refundable"). Does NOT send it. After revising, show Max the new draft and ask if he wants it sent.', input_schema: { type: 'object', properties: { number: { type: 'integer' }, new_body: { type: 'string' }, new_subject: { type: 'string' }, instruction: { type: 'string' } }, required: ['number'] } },
  { name: 'snooze_queued', description: 'Snooze a queued item so it drops off the list for a number of days (default 3).', input_schema: { type: 'object', properties: { number: { type: 'integer' }, days: { type: 'integer' } }, required: ['number'] } },
  { name: 'dismiss_queued', description: 'Remove a queued item without sending it (Max has decided not to action it). Optionally also mark the job as not proceeding (Declined / Lost) so the Brain stops chasing.', input_schema: { type: 'object', properties: { number: { type: 'integer' }, mark_not_proceeding: { type: 'boolean' } }, required: ['number'] } },
  { name: 'lookup_job', description: 'Look up everything we know about a customer/job: stage, whether the survey is done, whether the survey fee is paid, the quote and its status, works payments, and contact details. Use this to answer questions.', input_schema: { type: 'object', properties: { customer: { type: 'string' } }, required: ['customer'] } },
  { name: 'send_queued_replies', description: 'Approve and send one or more queued items (by their number from list_pending). Sends each on its own channel (email or WhatsApp).', input_schema: { type: 'object', properties: { numbers: { type: 'array', items: { type: 'integer' } } }, required: ['numbers'] } },
  { name: 'message_customer', description: 'Send a message to a named customer. Write the full message text in HUBB style (British, warm, concise, no em dashes or exclamation marks). For email you MUST put the subject in the subject field, NEVER inside the message text. The message field is the body only (do not write "Subject:" in it).', input_schema: { type: 'object', properties: { customer: { type: 'string' }, channel: { type: 'string', enum: ['whatsapp', 'sms', 'email'] }, subject: { type: 'string', description: 'Email subject line (email only). Do not include the word "Subject:".' }, message: { type: 'string', description: 'The message body only. Never put a subject line in here.' } }, required: ['customer', 'channel', 'message'] } },
  { name: 'raise_invoice', description: 'Raise a WORKS invoice (deposit or balance, from the accepted quote) in Xero for a customer and get a Stripe payment link back. Does NOT send it to the customer. For any other amount use raise_custom_invoice.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, kind: { type: 'string', enum: ['deposit', 'balance'] } }, required: ['customer', 'kind'] } },
  { name: 'raise_custom_invoice', description: 'Raise a FREE-FORM invoice for any amount and description against a customer (not tied to a quote) in Xero, and get a Stripe payment link back. Use this whenever Max wants to invoice a customer for something specific. Give the amount Max states and whether it already includes VAT. Does NOT send it to the customer by itself.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, description: { type: 'string', description: 'What the invoice is for, e.g. "Additional damp proofing to rear wall".' }, amount: { type: 'number', description: 'The amount Max gave.' }, vat_inclusive: { type: 'boolean', description: 'True if the amount already includes VAT (default true). False if it is the net amount before VAT.' } }, required: ['customer', 'description', 'amount'] } },
  { name: 'send_payment_link', description: 'Send a customer their already-raised deposit or balance Stripe payment link.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, kind: { type: 'string', enum: ['deposit', 'balance'] } }, required: ['customer', 'kind'] } },
  { name: 'request_survey_payment', description: 'Ask a customer to pay their SURVEY FEE (£399+VAT) to release their report. Sends the payment link by WhatsApp via the approved report_ready_payment template (works whether or not their chat is open), emailing only if they have no WhatsApp. Also raises the Xero survey-fee invoice. Use this for the survey fee, NOT send_payment_link (which is for works deposit/balance).', input_schema: { type: 'object', properties: { customer: { type: 'string' } }, required: ['customer'] } },
  { name: 'sync_xero_contact', description: 'Push a customer\'s full contact card (name, email, phone, property address) into Xero so their contact record is complete, not just the invoice. Use when their Xero contact is missing details. Internal bookkeeping only, does not message the customer.', input_schema: { type: 'object', properties: { customer: { type: 'string' } }, required: ['customer'] } },
  { name: 'update_job', description: 'Update an EXISTING customer/job record in place. Use this to CHANGE a customer\'s email, phone, name or address (never create a new enquiry for someone already on the system). Fields: "email" (value = new email, also updates their GHL contact), "phone" (value = new phone), "name" (value = corrected name), "address" (value = property address), "mark_fee_paid" (optional value = date), "stage" (value = a pipeline stage), "note" (value = a standing note), "mark_not_proceeding".', input_schema: { type: 'object', properties: { customer: { type: 'string' }, field: { type: 'string', enum: ['email', 'phone', 'name', 'address', 'mark_fee_paid', 'stage', 'note', 'mark_not_proceeding'] }, value: { type: 'string' } }, required: ['customer', 'field'] } },
  { name: 'search_inbox', description: 'Search the propertycare@ Gmail inbox for emails matching a query (a person, company, subject or topic). Use this to find information in emails: invoices, supplier messages, anything a customer or supplier sent by email.', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'knowledge_lookup', description: 'Look up HUBB facts from the knowledge base: pricing, guarantees, services offered, service areas, company details, policies, and answers to common customer questions. Use this before answering anything about how HUBB works or quoting facts/prices, so answers are consistent and correct.', input_schema: { type: 'object', properties: { query: { type: 'string' }, category: { type: 'string', enum: ['pricing', 'guarantee', 'service', 'company', 'policy', 'faq'] } }, required: ['query'] } },
  { name: 'lookup_playbook', description: 'Pull the full text of one of Max\'s message TEMPLATES or SOP playbooks (listed in your instructions). Use this when a template or playbook applies to what you are doing, for example before drafting a booking confirmation or following a standard process, so you follow Max\'s preferred wording and steps.', input_schema: { type: 'object', properties: { query: { type: 'string' }, kind: { type: 'string', enum: ['template', 'sop'] } }, required: ['query'] } },
  { name: 'create_enquiry', description: 'Create a brand-new enquiry/job in the system for someone who is not on it yet (a new lead from a call, referral or email). Use this FIRST when Max wants to contact or book someone who does not already exist, then you can message or book them. Email is required so we can reach them; address and postcode can be left out and filled in later.', input_schema: { type: 'object', properties: { name: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, address: { type: 'string' }, postcode: { type: 'string' }, notes: { type: 'string' } }, required: ['name', 'email'] } },
  { name: 'book_survey', description: 'Book a survey appointment for a customer: set the date, time and (optionally) which surveyor. Date must be YYYY-MM-DD, time HH:mm (24h). Moves the job to the Booked stage. This is an internal record change and does NOT message the customer.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, date: { type: 'string' }, time: { type: 'string' }, surveyor: { type: 'string' } }, required: ['customer', 'date'] } },
  { name: 'revise_quote', description: 'Revise a customer\'s existing quote by removing one or more line items (for example the customer does not want the painting or redecoration done). Give short fragments of the lines to remove. It recalculates the totals, re-bases the Insurance-Backed Guarantee, and regenerates the quote PDF. ALWAYS preview first (preview true) to show Max the new total and remaining lines, then apply (preview false) once he is happy. Does NOT send anything to the customer.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, remove: { type: 'array', items: { type: 'string' } }, preview: { type: 'boolean' } }, required: ['customer', 'remove'] } },
  { name: 'send_quote', description: 'Email the customer their current quote (the latest/revised version) as a PDF attachment, with a short covering note. Use after revising a quote, or to re-send one. Marks it sent and moves the job to Quote sent.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, message: { type: 'string', description: 'Optional short covering note in HUBB style. If omitted a standard one is used.' } }, required: ['customer'] } },
  { name: 'send_booking_confirmation', description: 'Confirm a remedial-works customer is going ahead: marks their quote accepted, raises the 20 percent deposit on the quote total, and sends the STANDARD works booking confirmation (fixed HUBB format, figures auto-calculated from the quote) with the deposit link. You do NOT write the message; you supply the booking details. Before sending, make sure you have the start date, start time, expected duration and the access arrangement - ask Max for any you do not have.', input_schema: { type: 'object', properties: { customer: { type: 'string' }, works_date: { type: 'string', description: 'Agreed works start date, YYYY-MM-DD.' }, start_time: { type: 'string', description: 'Approx arrival time, e.g. "8:30am".' }, duration_days: { type: 'integer', description: 'Expected duration in working days.' }, access: { type: 'string', description: 'Access arrangement, e.g. "key safe code to follow", "someone on site".' }, parking: { type: 'string', description: 'Parking, e.g. "one vehicle" (default), "two vehicles".' }, contact: { type: 'string', description: 'On-site point of contact (default Lewis).' }, include_cert_line: { type: 'boolean', description: 'Include the gas/electrical/plumbing certification line (default true).' }, channel: { type: 'string', enum: ['email', 'whatsapp'] } }, required: ['customer'] } },
]

export async function exec(name, input) {
  const db = admin()
  if (name === 'list_pending') {
    const { items, jobById } = await queueItems()
    if (!items.length) return 'Nothing is waiting for approval.'
    return items.map((it, i) => {
      const preview = (it.draft_body || it.reasoning || it.reason || '').replace(/\s+/g, ' ').slice(0, 90)
      return `${i + 1}. ${jobById[it.job_id]?.customer_name || '?'} [${it.channel || 'email'}] — ${preview}`
    }).join('\n')
  }
  if (name === 'show_queued') {
    const { items, jobById } = await queueItems()
    const it = items[(input.number || 0) - 1]
    if (!it) return `There is no item number ${input.number}. Use list_pending to see the current numbers.`
    const job = jobById[it.job_id] || {}
    return [
      `Item ${input.number}: ${job.customer_name || '?'}`,
      `Channel: ${it.channel || 'email'}`,
      `Why: ${it.reason || it.reasoning || '(not recorded)'}`,
      it.inbound ? `Customer said: ${String(it.inbound).slice(0, 500)}` : '',
      it.note ? `Note on file: ${it.note}` : '',
      it.channel && it.channel !== 'whatsapp' && it.channel !== 'sms' ? `Subject: ${it.draft_subject || '(none)'}` : '',
      `Draft:\n${it.draft_body || '(empty)'}`,
    ].filter(Boolean).join('\n')
  }
  if (name === 'revise_queued') {
    const { items, jobById } = await queueItems()
    const it = items[(input.number || 0) - 1]
    if (!it) return `There is no item number ${input.number}. Use list_pending to see the current numbers.`
    const job = jobById[it.job_id] || {}
    const upd = { updated_at: new Date().toISOString() }
    if (input.new_body) {
      upd.draft_body = input.new_body
      if (input.new_subject) upd.draft_subject = input.new_subject
      if (input.instruction) upd.note = input.instruction
    } else if (input.instruction) {
      try {
        let drafted
        if (it.kind === 'reply' && it.inbound) drafted = await draftReplyIfNeeded({ jobId: it.job_id, inbound: it.inbound, channel: it.channel || 'email', notes: input.instruction, force: true })
        else drafted = await draftCustomerMessage({ jobId: it.job_id, kind: it.kind, notes: input.instruction, inbound: it.inbound || undefined })
        if (!drafted?.body) return 'I could not produce a new draft for that. Try giving the exact wording instead.'
        upd.draft_body = drafted.body
        if (drafted.subject) upd.draft_subject = drafted.subject
        upd.note = input.instruction
      } catch (e) { return `Could not redraft: ${e.message}` }
    } else {
      return 'Tell me either the exact new wording (new_body) or an instruction for how to change it.'
    }
    await db.from('brain_queue').update(upd).eq('id', it.id)
    return `Updated the draft for ${job.customer_name}. New message:\n${upd.draft_body}`
  }
  if (name === 'snooze_queued') {
    const { items, jobById } = await queueItems()
    const it = items[(input.number || 0) - 1]
    if (!it) return `There is no item number ${input.number}.`
    const days = input.days && input.days > 0 ? input.days : 3
    await db.from('brain_queue').update({ status: 'snoozed', snooze_until: new Date(Date.now() + days * 86400000).toISOString(), updated_at: new Date().toISOString() }).eq('id', it.id)
    return `Snoozed ${jobById[it.job_id]?.customer_name || 'that item'} for ${days} day${days === 1 ? '' : 's'}.`
  }
  if (name === 'dismiss_queued') {
    const { items, jobById } = await queueItems()
    const it = items[(input.number || 0) - 1]
    if (!it) return `There is no item number ${input.number}.`
    await db.from('brain_queue').update({ status: 'dismissed', updated_at: new Date().toISOString() }).eq('id', it.id)
    let extra = ''
    if (input.mark_not_proceeding) {
      const { data: job } = await db.from('survey_jobs').select('*').eq('id', it.job_id).single()
      if (job) { await db.from('survey_jobs').update({ pipeline_stage: 'lost', updated_at: new Date().toISOString() }).eq('id', job.id); await syncJobOpportunity({ ...job, pipeline_stage: 'lost' }, 'lost'); extra = ' and marked the job not proceeding' }
    }
    return `Dismissed the item for ${jobById[it.job_id]?.customer_name || 'that contact'}${extra}.`
  }
  if (name === 'lookup_job') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    const { data: survey } = await db.from('survey_data').select('completed_at').eq('job_id', job.id).maybeSingle()
    const { data: quotes } = await db.from('quotes').select('quote_number, total_inc_vat, sent_to_customer_at, customer_response').eq('job_id', job.id).order('created_at', { ascending: false })
    const q = quotes?.[0]
    return [
      `Customer: ${job.customer_name}`, `Property: ${job.property_address || '?'}`,
      `Stage: ${PIPELINE_LABEL[job.pipeline_stage] || job.pipeline_stage || '(unset)'}`,
      `Survey completed: ${survey?.completed_at ? fmtDate(survey.completed_at) : 'no'}`,
      `Survey fee paid: ${job.survey_fee_paid_at ? 'YES on ' + fmtDate(job.survey_fee_paid_at) : 'not recorded'}`,
      q ? `Quote ${q.quote_number}: £${q.total_inc_vat} inc VAT, sent ${q.sent_to_customer_at ? fmtDate(q.sent_to_customer_at) : 'no'}, response ${q.customer_response || 'none'}` : 'No quote raised',
      job.deposit_stripe_link ? `Deposit invoice: ${job.xero_deposit_invoice_number} (link exists)${job.deposit_paid_at ? ', PAID' : ''}` : '',
      job.balance_stripe_link ? `Balance invoice: ${job.xero_balance_invoice_number}${job.balance_paid_at ? ', PAID' : ''}` : '',
      job.brain_context ? `Notes: ${job.brain_context}` : '',
      `Contact: ${job.customer_email || 'no email'} / ${job.ghl_contact_id ? 'WhatsApp on file' : 'no WhatsApp'}`,
    ].filter(Boolean).join('\n')
  }
  if (name === 'send_queued_replies') {
    const { items, jobById } = await queueItems()
    const out = []
    for (const n of input.numbers || []) {
      const it = items[n - 1]; if (!it) { out.push(`#${n} not found`); continue }
      const job = jobById[it.job_id] || {}
      if (!it.draft_body) { out.push(`#${n} (${job.customer_name || '?'}) has no drafted message — open it in the app`); continue }
      try {
        if ((it.channel || 'email') === 'email') await sendBrandedEmail({ to: it.draft_to || job.customer_email, subject: it.draft_subject || 'HUBB Group Property Care', body: it.draft_body, jobId: it.job_id, attach: Array.isArray(it.draft_attach) ? it.draft_attach : [] })
        else {
          if (!job.ghl_contact_id) throw new Error('no WhatsApp contact')
          if (it.channel === 'whatsapp' && !(await whatsAppWindowOpen(job.ghl_contact_id))) throw new Error('WhatsApp 24h window closed, would not deliver')
          await sendMessage({ type: it.channel === 'sms' ? 'SMS' : 'WhatsApp', contactId: job.ghl_contact_id, message: it.draft_body })
        }
        await db.from('brain_queue').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', it.id)
        out.push(`sent to ${job.customer_name}`)
      } catch (e) { out.push(`FAILED ${job.customer_name}: ${e.message}`) }
    }
    return out.join('; ')
  }
  if (name === 'message_customer') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    const ch = input.channel || 'whatsapp'
    if (ch === 'whatsapp' && !(await whatsAppWindowOpen(job.ghl_contact_id))) {
      return `I cannot WhatsApp ${job.customer_name} right now: the 24-hour window is closed (they have not messaged in the last day) and our WhatsApp templates are not Meta-approved yet, so it would not deliver.${job.customer_email ? ' I can email them instead, shall I?' : ' There is also no email on file for them.'}`
    }
    try {
      if (ch === 'email') await sendBrandedEmail({ to: job.customer_email, subject: input.subject || 'HUBB Group Property Care', body: input.message, jobId: job.id })
      else { if (!job.ghl_contact_id) throw new Error('no WhatsApp contact on file'); await sendMessage({ type: ch === 'sms' ? 'SMS' : 'WhatsApp', contactId: job.ghl_contact_id, message: input.message }) }
      await db.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'owner_sent_via_whatsapp', detail: `Max sent a ${ch} message to ${job.customer_name}` })
      return `Sent to ${job.customer_name} on ${ch}.`
    } catch (e) { return `Could not send to ${job.customer_name}: ${e.message}` }
  }
  if (name === 'raise_invoice') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    try { const res = await raiseWorksInvoice({ jobId: job.id, kind: input.kind }); return `${input.kind} invoice ${res.invoiceNumber} raised for ${job.customer_name}, £${res.total.toFixed(2)} inc VAT. Pay link: ${res.link}` }
    catch (e) { return `Could not raise the ${input.kind} invoice for ${job.customer_name}: ${e.message}` }
  }
  if (name === 'raise_custom_invoice') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    const inclusive = input.vat_inclusive !== false // default: amount includes VAT
    const amountExVat = inclusive ? Number(input.amount) / 1.2 : Number(input.amount)
    try {
      const res = await raiseCustomInvoice({ jobId: job.id, description: input.description, amountExVat })
      return `Invoice ${res.invoiceNumber} raised for ${job.customer_name}: ${input.description}, £${res.total.toFixed(2)} inc VAT. Pay link: ${res.link}`
    } catch (e) { return `Could not raise the invoice for ${job.customer_name}: ${e.message}` }
  }
  if (name === 'request_survey_payment') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    try {
      const r = await requestSurveyPayment(job.id)
      return r.channel === 'whatsapp'
        ? `Sent ${r.customerName} their survey fee payment request by WhatsApp (report_ready_payment template) with the secure link. The report releases automatically when they pay.`
        : `Emailed ${r.customerName} their survey fee payment request with the secure link (no WhatsApp on file). The report releases automatically when they pay.`
    } catch (e) { return `Could not send the survey payment request: ${e.message}` }
  }
  if (name === 'sync_xero_contact') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    if (!job.customer_email) return `${job.customer_name} has no email on file, so I cannot match or create their Xero contact.`
    try {
      const r = await syncContactCard({ name: job.customer_name, email: job.customer_email, phone: job.customer_phone, address: job.property_address, postcode: job.property_postcode, force: true })
      return r.action === 'created' ? `Created ${job.customer_name}'s full Xero contact card.` : `Updated ${job.customer_name}'s Xero contact card (${r.added.join(', ') || 'no changes needed'}).`
    } catch (e) { return `Could not update the Xero contact: ${e.message}` }
  }
  if (name === 'send_payment_link') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    const link = input.kind === 'deposit' ? job.deposit_stripe_link : job.balance_stripe_link
    if (!link) return `No ${input.kind} link exists for ${job.customer_name} yet. Raise the ${input.kind} invoice first.`
    if (!(await whatsAppWindowOpen(job.ghl_contact_id))) return `I cannot WhatsApp ${job.customer_name} the link right now (24-hour window closed).${job.customer_email ? ' I can email it instead, shall I?' : ''}`
    try {
      if (!job.ghl_contact_id) throw new Error('no WhatsApp contact')
      const first = (job.customer_name || '').split(' ')[0]
      await sendMessage({ type: 'WhatsApp', contactId: job.ghl_contact_id, message: `Hi ${first}, here is the secure link to pay your ${input.kind}: ${link}` })
      return `Sent the ${input.kind} link to ${job.customer_name} on WhatsApp.`
    } catch (e) { return `Could not send: ${e.message}` }
  }
  if (name === 'update_job') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    const upd = { updated_at: new Date().toISOString() }
    let ghlNote = ''
    if (input.field === 'email') {
      if (!input.value || !/.+@.+\..+/.test(input.value)) return 'Give me a valid email address.'
      upd.customer_email = input.value.trim()
      if (job.ghl_contact_id) { try { await ghl(`/contacts/${job.ghl_contact_id}`, { method: 'PUT', body: { email: input.value.trim() } }); ghlNote = ' (also updated in GHL)' } catch { ghlNote = ' (app updated; GHL update failed)' } }
    }
    else if (input.field === 'phone') {
      upd.customer_phone = input.value || null
      if (job.ghl_contact_id && input.value) { try { await ghl(`/contacts/${job.ghl_contact_id}`, { method: 'PUT', body: { phone: input.value.trim() } }); ghlNote = ' (also updated in GHL)' } catch { ghlNote = ' (app updated; GHL update failed)' } }
    }
    else if (input.field === 'name') { if (!input.value) return 'Give me the corrected name.'; upd.customer_name = input.value.trim() }
    else if (input.field === 'address') upd.property_address = input.value || null
    else if (input.field === 'mark_fee_paid') upd.survey_fee_paid_at = input.value ? new Date(input.value).toISOString() : new Date().toISOString()
    else if (input.field === 'stage') { const ok = PIPELINE.some((s) => s.key === input.value); if (!ok) return `Unknown stage "${input.value}". Options: ${PIPELINE.map((s) => s.key).join(', ')}`; upd.pipeline_stage = input.value }
    else if (input.field === 'note') upd.brain_context = [job.brain_context, input.value].filter(Boolean).join('\n')
    else if (input.field === 'mark_not_proceeding') upd.pipeline_stage = 'lost'
    await db.from('survey_jobs').update(upd).eq('id', job.id)
    if (upd.pipeline_stage) await syncJobOpportunity({ ...job, ...upd }, upd.pipeline_stage)
    await db.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'owner_updated_job', detail: `Max via WhatsApp: ${input.field} ${input.value || ''}`.slice(0, 180) })
    return `Updated ${job.customer_name}: ${input.field}${input.value ? ' = ' + input.value : ''}${ghlNote}.`
  }
  if (name === 'search_inbox') {
    const emails = await searchInbox({ query: input.query, days: 60, limit: 6 })
    if (!emails.length) return `No emails found matching "${input.query}" in the last 60 days.`
    return emails.map((e) => `From ${e.fromName || e.from} <${e.from}> on ${fmtDate(e.date)}\nSubject: ${e.subject}\n${(e.text || '').slice(0, 600)}`).join('\n\n---\n\n')
  }
  if (name === 'knowledge_lookup') {
    return formatKnowledge(await getKnowledge({ query: input.query, category: input.category }))
  }
  if (name === 'lookup_playbook') {
    return formatDirectives(await lookupDirective({ query: input.query, kind: input.kind }))
  }
  if (name === 'create_enquiry') {
    if (!input.name || !input.email) return 'I need at least a name and an email to create the enquiry.'
    // Guard against duplicating someone already on the system: match on email,
    // or on first + last name (so a decorated name cannot slip past).
    let existing = null
    const em = String(input.email).trim()
    const { data: byEmail } = await db.from('survey_jobs').select('customer_name, job_number').ilike('customer_email', em).limit(1)
    if (byEmail?.length) existing = byEmail[0]
    if (!existing) {
      const toks = String(input.name).trim().split(/\s+/).filter(Boolean)
      const first = toks[0], last = toks[toks.length - 1]
      if (first && last) {
        const { data: byName } = await db.from('survey_jobs').select('customer_name, job_number').ilike('customer_name', `%${first}%`).ilike('customer_name', `%${last}%`).limit(1)
        if (byName?.length) existing = byName[0]
      }
    }
    if (existing) return `${existing.customer_name} (${existing.job_number}) already looks to be on the system. If you just need to change their details, such as their email, update the existing record with update_job (do NOT create a new enquiry). If this is genuinely a different person, tell me and I will add them.`
    try {
      const job = await createJob({ name: input.name, email: input.email, phone: input.phone, address: input.address, postcode: input.postcode, notes: input.notes })
      await db.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'owner_created_enquiry', detail: `Max via WhatsApp created enquiry for ${job.customer_name} (${job.job_number})` })
      return `Created ${job.customer_name} (${job.job_number}) in the system. I can email them or book a survey now.`
    } catch (e) { return `Could not create the enquiry: ${e.message}` }
  }
  if (name === 'revise_quote') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    try {
      const r = await reviseQuote({ jobId: job.id, remove: input.remove || [], preview: input.preview === true })
      if (r.changed === false) return r.message
      const head = r.preview ? `Preview for ${job.customer_name} (not saved yet)` : `Revised ${job.customer_name}'s quote ${r.quoteNumber}`
      const removed = `Removed: ${r.removed.join(', ')}.`
      const ibg = r.ibgRebasedTo != null ? ` IBG re-based to £${r.ibgRebasedTo.toFixed(2)}.` : ''
      return `${head}. ${removed}${ibg}\nNew total: £${r.newTotalIncVat.toFixed(2)} inc VAT.\nLines now:\n${r.lines.join('\n')}${r.preview ? '\n\nSay the word and I will apply it, then send it.' : ''}`
    } catch (e) { return `Could not revise the quote: ${e.message}` }
  }
  if (name === 'send_quote') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    if (!job.customer_email) return `${job.customer_name} has no email on file to send the quote to.`
    const { data: quotes } = await db.from('quotes').select('id, quote_number, total_inc_vat').eq('job_id', job.id).order('created_at', { ascending: false })
    const quote = quotes?.[0]
    if (!quote) return `${job.customer_name} does not have a quote to send.`
    const first = (job.customer_name || '').split(' ')[0] || 'there'
    const body = input.message || `Dear ${first},\n\nPlease find your updated quotation attached. The total is £${Number(quote.total_inc_vat).toLocaleString('en-GB', { minimumFractionDigits: 2 })} including VAT. Please let us know if you would like to go ahead and we will book the works in.\n\nKind regards,`
    try {
      await sendBrandedEmail({ to: job.customer_email, subject: `Your updated quotation — HUBB Group Property Care [${quote.quote_number}]`, body, jobId: job.id, attach: ['quote'] })
      const now = new Date().toISOString()
      await db.from('quotes').update({ sent_to_customer_at: now, customer_response: null, customer_responded_at: null }).eq('id', quote.id)
      await db.from('survey_jobs').update({ pipeline_stage: 'quote_sent', status: 'quote_sent', updated_at: now }).eq('id', job.id)
      await syncJobOpportunity({ ...job, pipeline_stage: 'quote_sent' }, 'quote_sent', { monetaryValue: Number(quote.total_inc_vat) || 0 })
      await db.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'quote_sent', detail: `Quote ${quote.quote_number} emailed to ${job.customer_email} by Max via WhatsApp` })
      return `Sent quote ${quote.quote_number} to ${job.customer_name} at ${job.customer_email}.`
    } catch (e) { return `Could not send the quote: ${e.message}` }
  }
  if (name === 'send_booking_confirmation') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    const { data: quotes } = await db.from('quotes').select('id, quote_number, subtotal, total_inc_vat, customer_response').eq('job_id', job.id).order('created_at', { ascending: false })
    const quote = quotes?.[0]
    if (!quote) return `${job.customer_name} has no quote to confirm.`
    if (input.works_date && !/^\d{4}-\d{2}-\d{2}$/.test(input.works_date)) return `The works date needs to be YYYY-MM-DD.`
    // 1) Mark the quote accepted + advance the pipeline (+ set the works schedule).
    const now = new Date().toISOString()
    await db.from('quotes').update({ customer_response: 'accepted', customer_responded_at: now }).eq('id', quote.id)
    const stage = input.works_date ? 'works_booked' : 'accepted'
    const jobPatch = { pipeline_stage: stage, status: 'accepted', updated_at: now }
    try { const { worksFromSurvey } = await import('../../_lib/worksFromSurvey.js'); await worksFromSurvey(db, job.id, quote.id) } catch (e) { console.error('worksFromSurvey', e.message) }
    if (input.works_date) { jobPatch.works_booked_date = input.works_date; jobPatch.works_start_date = input.works_date }
    if (input.duration_days) jobPatch.works_days = Number(input.duration_days)
    await db.from('survey_jobs').update(jobPatch).eq('id', job.id)
    await syncJobOpportunity({ ...job, ...jobPatch }, stage, { monetaryValue: Number(quote.total_inc_vat) || 0 })
    // 2) Raise (or reuse) the 20% deposit invoice + Stripe link.
    let link = job.deposit_stripe_link
    try {
      const res = await raiseWorksInvoice({ jobId: job.id, kind: 'deposit' })
      link = res.link
    } catch (e) {
      if (!/already raised/i.test(e.message) || !link) {
        const { data: j2 } = await db.from('survey_jobs').select('deposit_stripe_link').eq('id', job.id).maybeSingle()
        link = j2?.deposit_stripe_link || link
        if (!link) return `I set ${job.customer_name} to accepted, but could not raise the deposit: ${e.message}`
      }
    }
    // 3) Build the standard works booking confirmation + send it.
    const body = buildWorksBooking({ job: { ...job, ...jobPatch }, quote, link, opts: {
      startDate: input.works_date, startTime: input.start_time, durationDays: input.duration_days,
      access: input.access, parking: input.parking, contact: input.contact, certLine: input.include_cert_line !== false,
    } })
    if (/\[start date\]|\[start time to confirm\]/.test(body)) {
      return `I have the figures ready but I need the ${[!input.works_date && 'start date', !input.start_time && 'start time'].filter(Boolean).join(' and ')} before I send. Give me that and I will send it.`
    }
    const ch = input.channel || 'email'
    try {
      if (ch === 'whatsapp') {
        if (!job.ghl_contact_id || !(await whatsAppWindowOpen(job.ghl_contact_id))) return `Quote accepted, deposit raised, works booked for ${job.customer_name}. I could not WhatsApp the confirmation (24h window closed); shall I email it instead?`
        await sendMessage({ type: 'WhatsApp', contactId: job.ghl_contact_id, message: body })
      } else {
        if (!job.customer_email) return `Quote accepted and deposit raised, but ${job.customer_name} has no email. Deposit link: ${link}`
        await sendBrandedEmail({ to: job.customer_email, subject: `Your works booking — HUBB Group Property Care [${quote.quote_number}]`, body, jobId: job.id })
      }
      await db.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'booking_confirmation_sent', detail: `Works booking confirmation + deposit link sent to ${job.customer_name} on ${ch}${input.works_date ? ` (works ${input.works_date})` : ''}` })
      return `Done. ${job.customer_name}'s quote is accepted${input.works_date ? `, works booked for ${fmtDate(input.works_date)}` : ''}, deposit invoice raised, and the full booking confirmation with the deposit link sent on ${ch}.`
    } catch (e) { return `Quote accepted and deposit raised, but sending the confirmation failed: ${e.message}. Deposit link: ${link}` }
  }
  if (name === 'book_survey') {
    const { job, error } = await resolveJob(input.customer); if (error) return error
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || '')) return `The date needs to be YYYY-MM-DD (you gave "${input.date || ''}").`
    let surveyorId = job.assigned_surveyor_id, surveyorName = null
    if (input.surveyor) { const s = await resolveSurveyor(input.surveyor); if (s.error) return s.error; surveyorId = s.id; surveyorName = s.name }
    const upd = { survey_date: input.date, survey_time: input.time || job.survey_time || null, assigned_surveyor_id: surveyorId, pipeline_stage: 'booked', status: 'booked', updated_at: new Date().toISOString() }
    await db.from('survey_jobs').update(upd).eq('id', job.id)
    await syncJobOpportunity({ ...job, ...upd }, 'booked')
    await db.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'owner_booked_survey', detail: `Max via WhatsApp booked survey for ${job.customer_name} on ${input.date}${input.time ? ' ' + input.time : ''}${surveyorName ? ' with ' + surveyorName : ''}` })
    return `Booked ${job.customer_name} in for ${fmtDate(input.date)}${input.time ? ' at ' + input.time : ''}${surveyorName ? ' with ' + surveyorName : ''}. Want me to send them a confirmation?`
  }
  return `Unknown tool ${name}`
}

// Plain-English description of an outbound/money action, shown to Max when
// the assistant asks him to confirm it. Deterministic: built from the real
// records, never from the model's own paraphrase.
export async function describeAction(name, input = {}) {
  const who = async () => { const r = await resolveJob(input.customer); return r.job ? r.job.customer_name : `"${input.customer}"` }
  try {
    if (name === 'send_queued_replies') {
      const { items, jobById } = await queueItems()
      const parts = (input.numbers || []).map((n) => { const it = items[n - 1]; return it ? `#${n} ${jobById[it.job_id]?.customer_name || '?'} (${it.channel || 'email'})` : `#${n} (not found)` })
      return `Send queued message${parts.length === 1 ? '' : 's'}: ${parts.join(', ')}`
    }
    if (name === 'message_customer') return `Send ${input.channel || 'whatsapp'} to ${await who()}${input.subject ? ` with subject "${input.subject}"` : ''}: "${String(input.message || '').replace(/\s+/g, ' ').slice(0, 160)}${String(input.message || '').length > 160 ? '…' : ''}"`
    if (name === 'raise_invoice') return `Raise the ${input.kind} invoice for ${await who()} in Xero (Stripe link comes back, nothing sent)`
    if (name === 'raise_custom_invoice') return `Raise a custom invoice for ${await who()}: £${Number(input.amount).toFixed(2)} ${input.vat_inclusive === false ? 'plus VAT' : 'including VAT'} for "${input.description}"`
    if (name === 'send_payment_link') return `Send ${await who()} their ${input.kind} payment link`
    if (name === 'request_survey_payment') return `Ask ${await who()} to pay the £399 + VAT survey fee (WhatsApp template, raises the Xero invoice)`
    if (name === 'send_quote') return `Email ${await who()} their current quote PDF`
    if (name === 'send_booking_confirmation') return `Confirm ${await who()} is going ahead: mark the quote accepted, raise the 20% deposit, and send the booking confirmation by ${input.channel || 'email'}${input.works_date ? ` for works starting ${fmtDate(input.works_date)}` : ''}`
  } catch { /* fall through */ }
  return `${name} ${JSON.stringify(input)}`
}
