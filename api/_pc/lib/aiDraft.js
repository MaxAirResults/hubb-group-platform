import Anthropic from '@anthropic-ai/sdk'
import { admin } from './supabaseAdmin.js'
import { coreFacts } from './knowledge.js'
import { agentRules } from './directives.js'

// What each Brain message should achieve, by kind.
export const MESSAGE_GOAL = {
  chase_report_payment:
    'The survey is done and the report is ready, but the survey fee has not yet been paid, so the report has not been released. Politely remind the customer that payment of the survey fee releases their full report, and include the secure payment link provided below. Keep it warm and brief, not heavy-handed.',
  send_report:
    'The survey fee has been paid. Send the customer their completed survey report (attached separately). Thank them, say the report sets out what was found, the likely cause and the recommendations, that it is suitable for their records and for insurers or the local authority if needed, and that we only prepare a quotation for the works on request, so they should reply or call if they would like one.',
  report_followup:
    'We delivered the survey report a little while ago and have not heard back. Send a light, no-pressure follow-up checking whether they had any questions about the findings and letting them know we can prepare a quotation for the recommended works whenever they are ready. Do not be pushy.',
  quote_followup:
    'We sent a quotation for the works a few days ago and have not had a response. Send a brief, friendly follow-up asking whether they have had a chance to consider it and whether they have any questions, and offering to talk it through. Do not apply pressure or discount.',
  post_acceptance:
    'The customer has accepted our quotation. Thank them, confirm we are pleased to go ahead, and ask for their availability over the coming weeks so we can book the works in. Mention we will confirm the booked dates in writing once agreed.',
  works_payment:
    'The works are now complete. Thank the customer, confirm completion, and request payment of the balance. Leave a clear placeholder [ PAYMENT LINK ] on its own line for the office to paste the payment link, and say that once payment is received we will issue their guarantee and any final documentation.',
  review_request:
    'The job is complete and paid. Send a short, genuine thank-you and politely ask whether they would be willing to leave us a Google review, as it helps a great deal. Keep it brief and warm, with no incentive offered.',
  reply:
    'The customer has sent us a message (included below). Draft a helpful, professional reply that directly answers what they asked or addresses what they raised. If they asked something we do not have the information for, acknowledge it and say we will confirm. Do not invent facts, prices or commitments.',
}

// Read a customer's inbound message and decide whether it needs a reply; if so,
// draft it in HUBB's voice. Returns { needsReply, subject, body }. A simple
// thanks / acknowledgement / pleasantry / media-only message returns needsReply
// false so the Brain can skip it (no noise in the approval queue).
export async function draftReplyIfNeeded({ jobId, inbound, channel = 'email', notes, force = false, inboundDate }) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('AI drafting is not configured.')
  if (!inbound || !String(inbound).trim()) return { needsReply: false, subject: '', body: '' }

  const sb = admin()
  const [{ data: job }, { data: survey }, { data: quotes }] = await Promise.all([
    sb.from('survey_jobs').select('customer_name, property_address, brain_context, pipeline_stage, survey_date, survey_fee_paid_at, report_payment_requested_at, payment_received_at, practical_completion_date').eq('id', jobId).maybeSingle(),
    sb.from('survey_data').select('completed_at').eq('job_id', jobId).maybeSingle(),
    sb.from('quotes').select('quote_number, sent_to_customer_at, customer_response, customer_responded_at').eq('job_id', jobId),
  ])
  const firstName = (job?.customer_name || '').split(' ')[0] || 'there'
  const chat = channel === 'whatsapp' || channel === 'sms'
  const contextLine = job?.brain_context ? `\n\nStanding notes about this contact (take these into account): ${job.brain_context}` : ''

  // Current situation of the job, so the AI can judge whether the message has
  // been overtaken by events (e.g. a pre-survey question once the survey is done).
  const d = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null)
  const q = (quotes || []).sort((a, b) => (b.sent_to_customer_at ? 1 : 0) - (a.sent_to_customer_at ? 1 : 0))[0] || {}
  const situation = [
    `Today's date: ${d(new Date())}`,
    inboundDate ? `This message was received on: ${d(inboundDate)}` : '',
    survey?.completed_at ? `Survey: completed on ${d(survey.completed_at)}` : `Survey: not yet carried out${job?.survey_date ? ` (booked for ${d(job.survey_date)})` : ''}`,
    `Survey fee: ${job?.survey_fee_paid_at ? `paid on ${d(job.survey_fee_paid_at)}` : 'not paid'}`,
    q.sent_to_customer_at ? `Quotation ${q.quote_number || ''}: sent on ${d(q.sent_to_customer_at)}${q.customer_response === 'accepted' ? ', ACCEPTED' : q.customer_response === 'declined' ? ', declined' : ''}` : 'Quotation: not sent yet',
    job?.practical_completion_date ? `Works: completed on ${d(job.practical_completion_date)}` : '',
    job?.payment_received_at ? `Works payment: received on ${d(job.payment_received_at)}` : '',
  ].filter(Boolean).join('\n')

  const styleBlock = chat
    ? `The customer messaged us on ${channel === 'sms' ? 'SMS' : 'WhatsApp'}, so reply on the SAME channel: a short, direct ${channel === 'sms' ? 'text' : 'WhatsApp'} message, one to three sentences. Open with "Hi ${firstName}," (not "Dear"). Natural and human, like a quick message from the office, but still professional. Get straight to the point, no filler. No email subject, no "Kind regards", no signature. British English. No em dashes, no emojis, no exclamation marks. Leave the subject empty.`
    : `Reply by email, briefly and directly. Formal but human, like a busy professional typed it quickly, not AI. British English. State the point in the first sentence, no filler openers ("We hope this finds you well", "We are writing to", "Further to"). Keep it short, three to five sentences at most. No em dashes or en dashes, no exclamation marks, no emojis. Address them as "Dear ${firstName}," and end the body with exactly "Kind regards," on its own line, with no name or signature after it. Give a short, plain subject line.`

  const noteLine = notes ? `\n\nInstruction from the office (follow this): ${notes}` : ''
  const decideBlock = force
    ? `A reply is required. Write it. Set needs_reply to true.`
    : `Decide whether this message STILL NEEDS a reply from us, using the current situation:
- YES if it asks a question, reports a problem, makes a request, gives a correction (e.g. a changed email), chases us for something, or otherwise still expects a response that has not already been dealt with.
- NO if it is only an acknowledgement, thanks, pleasantry or media with no request; OR if it has been OVERTAKEN BY EVENTS and is no longer relevant. Use your initiative here: judge it against where the job is NOW. For example, a description of the works or a question sent BEFORE the survey no longer needs a reply once the survey has been completed; a chase for the report no longer needs a reply once the report has been sent; anything already resolved by a later step needs no reply.
If a reply is genuinely still needed, write it. Otherwise set needs_reply to false and leave subject and body empty.`

  const [facts, rules] = await Promise.all([coreFacts(), agentRules()])
  const factsBlock = facts ? `\n\nHUBB FACTS you may rely on (use these for prices, guarantees, services, areas, policies; do not contradict them):\n${facts}` : ''
  const rulesBlock = rules ? `\n\nMAX'S STANDING INSTRUCTIONS (always follow these):\n${rules}` : ''

  const prompt = `A customer of HUBB Group Property Care (a UK damp, mould, fire and flood restoration firm) has sent this message regarding ${job?.property_address || 'their property'}:
"${String(inbound).slice(0, 1500)}"

CURRENT SITUATION OF THIS JOB (judge relevance against this):
${situation}${contextLine}${noteLine}${factsBlock}${rulesBlock}

${decideBlock}
${styleBlock}
Do not invent facts, prices, dates or commitments beyond the HUBB facts given above.`

  const schema = {
    type: 'object', additionalProperties: false,
    properties: { needs_reply: { type: 'boolean' }, subject: { type: 'string' }, body: { type: 'string' } },
    required: ['needs_reply', 'subject', 'body'],
  }
  const client = new Anthropic({ maxRetries: 4 })
  const message = await client.messages.create({
    model: 'claude-opus-5', max_tokens: 1500,
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  })
  const tb = (message.content || []).find((b) => b.type === 'text')
  if (!tb) throw new Error('AI returned no result.')
  const p = JSON.parse(tb.text)
  const clean = (s) => String(s || '').replace(/\s*[—–]\s*/g, ', ').replace(/,\s*,/g, ',')
  return { needsReply: !!p.needs_reply, subject: clean(p.subject), body: clean(p.body) }
}

// Draft a customer message in HUBB's voice. Pure function: returns { subject,
// body } or throws. Used by the ai-draft endpoint AND the Brain scheduler.
// `inbound` is an optional customer message to reply to (for kind 'reply').
export async function draftCustomerMessage({ jobId, kind, notes, inbound }) {
  const goal = MESSAGE_GOAL[kind]
  if (!goal) throw new Error(`Unknown message kind: ${kind}`)
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('AI drafting is not configured.')

  const sb = admin()
  const [{ data: job }, { data: survey }, { data: quotes }] = await Promise.all([
    sb.from('survey_jobs').select('*').eq('id', jobId).maybeSingle(),
    sb.from('survey_data').select('damp_type, severity, primary_cause, summary_findings').eq('job_id', jobId).maybeSingle(),
    sb.from('quotes').select('quote_number, total_inc_vat, valid_until, sent_to_customer_at, customer_response').eq('job_id', jobId),
  ])
  if (!job) throw new Error('Job not found')

  const rank = (q) => (q.customer_response === 'accepted' ? 3 : q.sent_to_customer_at ? 2 : 1)
  const quote = (quotes || []).sort((a, b) => rank(b) - rank(a) || (Number(b.total_inc_vat) || 0) - (Number(a.total_inc_vat) || 0))[0] || {}

  const gbp = (n) => (n || n === 0 ? `£${Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '')
  const firstName = (job.customer_name || '').split(' ')[0] || 'there'

  const context = [
    `Customer first name: ${firstName}`,
    `Property address: ${job.property_address || '(not recorded)'}`,
    survey?.summary_findings ? `Survey summary: ${survey.summary_findings}` : '',
    survey?.damp_type?.length ? `Damp type(s): ${[].concat(survey.damp_type).join(', ')}` : '',
    survey?.primary_cause ? `Likely cause: ${survey.primary_cause}` : '',
    quote.quote_number ? `Quotation reference: ${quote.quote_number}` : '',
    quote.total_inc_vat ? `Quotation total (inc VAT): ${gbp(quote.total_inc_vat)}` : '',
    kind === 'chase_report_payment' && job.survey_fee_link ? `Secure payment link to include: ${job.survey_fee_link}` : '',
    job.brain_context ? `Standing notes about this contact (take these into account): ${job.brain_context}` : '',
    inbound ? `The customer's message to reply to: "${String(inbound).slice(0, 1500)}"` : '',
    notes ? `Extra instructions from the office: ${notes}` : '',
  ].filter(Boolean).join('\n')

  const [facts, rules] = await Promise.all([coreFacts(), agentRules()])
  const factsBlock = facts ? `\n\nHUBB FACTS you may rely on (prices, guarantees, services, areas, policies — do not contradict these):\n${facts}` : ''
  const rulesBlock = rules ? `\n\nMAX'S STANDING INSTRUCTIONS (always follow these):\n${rules}` : ''

  const prompt = `You are writing a customer email on behalf of HUBB Group Property Care, a UK damp, mould, fire and flood restoration company based in Essex. You are writing as the office, in the first-person plural ("we").

HOUSE STYLE (follow strictly):
- British English. Formal but DIRECT and human. Sound like a busy, experienced person at a family firm typed it quickly, NOT like AI or marketing copy.
- BE BRIEF AND TO THE POINT. State the reason for the message in the first sentence. Keep the whole thing short, ideally three to five sentences. Say only what needs saying and stop.
- Do NOT use opening filler such as "We hope this email finds you well", "I hope you are well", "We are writing to", "Further to", or "By way of a reminder". Start with the substance.
- Do NOT use em dashes or en dashes anywhere. Use commas, full stops or brackets instead.
- No exclamation marks. No emojis. No jargon, no repetition, no padding.
- Address the customer by their first name: "Dear ${firstName},".
- End the message body with exactly "Kind regards," on its own final line. Do NOT add any name, job title, company name, phone number, website or signature after it (an email signature is appended automatically).
- Do not invent facts, prices, dates or commitments that are not given in the context below. If a detail is not provided, write around it rather than guessing.
- Refer to accreditations only if relevant, and only ever "Federation of Damp" (never any other body).

WHAT THIS EMAIL NEEDS TO DO:
${goal}

JOB CONTEXT:
${context}${factsBlock}${rulesBlock}

Write the subject line and the email body.`

  const schema = {
    type: 'object',
    additionalProperties: false,
    properties: { subject: { type: 'string' }, body: { type: 'string' } },
    required: ['subject', 'body'],
  }

  const client = new Anthropic({ maxRetries: 4 })
  const message = await client.messages.create({
    model: 'claude-opus-5',
    max_tokens: 2000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  })
  const textBlock = (message.content || []).find((b) => b.type === 'text')
  if (!textBlock) throw new Error('AI returned no draft.')
  const parsed = JSON.parse(textBlock.text)
  const clean = (s) => String(s || '').replace(/\s*[—–]\s*/g, ', ').replace(/,\s*,/g, ',')
  return { subject: clean(parsed.subject), body: clean(parsed.body) }
}
