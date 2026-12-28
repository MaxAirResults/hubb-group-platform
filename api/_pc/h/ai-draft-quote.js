import Anthropic from '@anthropic-ai/sdk'
import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { draftCustomerMessage, draftReplyIfNeeded } from '../lib/aiDraft.js'

// The model call can take ~15-30s; give the serverless function room.
export const maxDuration = 60

// BRAIN: draft the next customer email for a job (thin wrapper over the shared
// helper so the ai-draft endpoint and the scheduler use identical logic).
async function draftMessage(req, res) {
  const { jobId, kind, notes, inbound, channel } = req.body || {}
  try {
    // Reply items are channel-aware (WhatsApp/SMS vs email); a manual re-draft
    // always produces a draft (force) and honours the office note.
    const out = kind === 'reply'
      ? await (async () => { const r = await draftReplyIfNeeded({ jobId, inbound, channel: channel || 'email', notes, force: true }); return { subject: r.subject, body: r.body } })()
      : await draftCustomerMessage({ jobId, kind, notes, inbound })
    return res.status(200).json(out)
  } catch (e) {
    const msg = e.message || 'AI drafting failed.'
    if (/Unknown message kind/.test(msg)) return res.status(400).json({ error: msg })
    if (/Job not found/.test(msg)) return res.status(404).json({ error: msg })
    throw e
  }
}

// AI DRAFT QUOTE — office/manager only.
// Reads the surveyor's specified works + findings + the pricing library and
// returns DRAFT priced quote lines for the office to review and adjust. It
// never writes anything and never sends anything — the office inserts the
// lines it wants and confirms every price before submitting. Human-in-the-loop
// on price is deliberate.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    await requireStaff(req.headers.authorization)
  } catch (e) {
    return res.status(e.status || 401).json({ error: e.message })
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(503).json({ error: 'AI drafting is not configured yet (missing API key).' })
  }

  const { jobId } = req.body || {}
  if (!jobId) return res.status(400).json({ error: 'jobId required' })

  const sb = admin()

  // Two modes share this endpoint (serverless function limit). A `kind` in the
  // body means the Brain wants a customer email; otherwise draft quote lines.
  if (req.body?.kind) {
    try {
      return await draftMessage(req, res, sb)
    } catch (e) {
      const status = e?.status
      const transient = status === 429 || status === 529 || (status >= 500 && status < 600)
      if (transient) return res.status(503).json({ error: 'The AI service is busy right now — please try drafting again in a few seconds.' })
      return res.status(500).json({ error: e.message || 'AI drafting failed.' })
    }
  }

  try {
    const [{ data: job }, { data: survey }, { data: templates }] = await Promise.all([
      sb.from('survey_jobs').select('customer_name, property_address').eq('id', jobId).maybeSingle(),
      sb.from('survey_data').select('*').eq('job_id', jobId).maybeSingle(),
      sb.from('pricing_templates').select('category, description, specification, unit, unit_price').eq('active', true),
    ])
    if (!job) return res.status(404).json({ error: 'Job not found' })
    const works = (survey?.recommendations || []).filter((r) => (r.work_item || '').trim())
    if (!works.length) {
      return res.status(409).json({ error: 'The surveyor has not specified any works to price.' })
    }

    const priceList = (templates || [])
      .map((t) => `- ${t.description} (${t.category}) — £${t.unit_price} per ${t.unit}${t.specification ? ` — ${t.specification}` : ''}`)
      .join('\n')

    const worksList = works
      .map((w, i) => `${i + 1}. ${w.work_item}${w.is_damp_proofing ? ' [DAMP-PROOFING]' : ''}\n   Quantity: ${w.quantity ?? '?'} ${w.unit || 'item'}\n   Spec: ${w.specification || '(none)'}`)
      .join('\n\n')

    const findings = [
      survey.damp_type?.length ? `Damp type(s): ${[].concat(survey.damp_type).join(', ')}` : '',
      survey.severity ? `Severity: ${survey.severity}` : '',
      survey.primary_cause ? `Primary cause: ${survey.primary_cause}` : '',
      survey.summary_findings ? `Summary: ${survey.summary_findings}` : '',
    ].filter(Boolean).join('\n')

    const prompt = `You are a senior estimator for HUBB Property Care, a UK damp, mould and waterproofing remediation company. Turn the surveyor's specified works into a priced quotation the office will review.

SURVEY FINDINGS
${findings || '(none recorded)'}

SPECIFIED WORKS (from the surveyor — this is the authoritative scope)
${worksList}

PRICING LIBRARY (use these exact unit prices where a work matches a listed item; otherwise estimate a sensible UK market rate)
${priceList || '(empty — estimate all prices)'}

INSTRUCTIONS
- Produce one quote line per specified work item, in the same order. Split a work item into multiple lines only if it clearly contains separately-priced elements.
- Write a clear, professional customer-facing "description" (short title) and a "specification" (1–3 sentences of what's included), based on the surveyor's spec — do not invent scope the surveyor didn't describe.
- Carry the surveyor's quantity and unit where given; choose a sensible unit ('item', 'm2', 'm', or 'hr') otherwise.
- Set unit_price to the price PER UNIT (ex VAT, GBP). Prefer a matching pricing-library rate; otherwise give a reasonable estimate.
- Set is_damp_proofing true only for genuine damp-proofing works (chemical DPC, timber treatment, waterproof render/tanking, structural waterproofing, replastering after damp works). For those, set damp_work_type to one of: chemical_dpc, timber_treatment, waterproof_render, structural_waterproofing, replastering. Otherwise is_damp_proofing false and damp_work_type "".
- In pricing_note, briefly say how you set the price (e.g. "pricing library: Waterproof Render System £65/m2" or "estimate — no library match").
- Do NOT add an Insurance-Backed Guarantee line, a survey-fee credit, VAT, or any total — the office adds those. Output only the works.`

    const schema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        lines: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              description: { type: 'string' },
              specification: { type: 'string' },
              quantity: { type: 'number' },
              unit: { type: 'string', enum: ['item', 'm2', 'm', 'hr'] },
              unit_price: { type: 'number' },
              is_damp_proofing: { type: 'boolean' },
              damp_work_type: {
                type: 'string',
                enum: ['', 'chemical_dpc', 'timber_treatment', 'waterproof_render', 'structural_waterproofing', 'replastering'],
              },
              pricing_note: { type: 'string' },
            },
            required: ['description', 'specification', 'quantity', 'unit', 'unit_price', 'is_damp_proofing', 'damp_work_type', 'pricing_note'],
          },
        },
      },
      required: ['lines'],
    }

    // maxRetries lets the SDK ride out transient 429/500/503/529 (overloaded)
    // responses with exponential backoff before it ever reaches the office.
    const client = new Anthropic({ maxRetries: 4 })
    const message = await client.messages.create({
      model: 'claude-opus-5',
      max_tokens: 8000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: prompt }],
    })

    const textBlock = (message.content || []).find((b) => b.type === 'text')
    if (!textBlock) throw new Error('AI returned no draft.')
    const parsed = JSON.parse(textBlock.text)
    return res.status(200).json({ lines: parsed.lines || [] })
  } catch (e) {
    const status = e?.status
    const transient = status === 429 || status === 529 || (status >= 500 && status < 600)
    if (transient) {
      return res.status(503).json({
        error: 'The AI service is busy right now — please tap “Draft quote with AI” again in a few seconds.',
      })
    }
    return res.status(500).json({ error: e.message || 'AI drafting failed.' })
  }
}
