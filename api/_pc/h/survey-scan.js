import Anthropic from '@anthropic-ai/sdk'
import { admin, requireUser } from '../lib/supabaseAdmin.js'
import { CUSTOMER_TYPES, PROPERTY_TYPES, BUILT, WALLS, NOTICED, CHECKS, CAUSES, OUTCOMES, NEXT_STEPS } from '../../../src/pc/lib/surveySheet.js'

export const config = { maxDuration: 60 }
const BUCKET = 'survey-files'

// Reads the photographed paper survey sheet (and sketch) and returns the digital
// sheet's fields as JSON. The surveyor checks it on screen before it is applied;
// nothing is written here.
const opts = (o) => o.map(([k, l]) => `${k} (${l})`).join(', ')
const SCHEMA = `{
  "customer_type": one of ${opts(CUSTOMER_TYPES)} or null,
  "property_type": one of ${opts(PROPERTY_TYPES)} or null,
  "property_age": one of ${opts(BUILT)} or null,
  "wall_type": one of ${opts(WALLS)} or null,
  "noticed": array of keys from ${opts(NOTICED)},
  "noticed_duration": string or null,
  "tried": string or null,
  "checks": array of keys from ${opts(CHECKS)},
  "humidity": number or null,
  "temperature": number or null,
  "rooms": array of { "name": string, "notes": string, "moisture_reading": number or null, "severity": "L"|"M"|"H"|null, "cause": string },
  "main_causes": array of keys from ${opts(CAUSES)},
  "recommend": string or null (what works are recommended, where, roughly how much),
  "outcome": one of ${opts(OUTCOMES)} or null,
  "next_step": one of ${opts(NEXT_STEPS)} or null,
  "price_given": number or null (inc VAT, pounds),
  "follow_up_on": "YYYY-MM-DD" or null,
  "paper_order_no": string or null,
  "measurements": array of { "where": string, "length_m": number or null, "height_m": number or null } (from the sketch or the notes),
  "description": string (3 to 6 plain sentences on what is going on at the property and what was told to the customer, written from the sheet),
  "unsure": array of short strings naming anything you could not read or were unsure of
}`

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'Sheet reading is not set up yet.' })
    const { user, profile } = await requireUser(req.headers.authorization)
    const { jobId } = req.body || {}
    if (!jobId) return res.status(400).json({ error: 'jobId is required' })
    const sb = admin()
    const { data: job } = await sb.from('survey_jobs').select('id, assigned_surveyor_id, customer_name, property_address').eq('id', jobId).single()
    if (!job) return res.status(404).json({ error: 'Job not found' })
    const staff = ['admin', 'owner', 'manager'].includes(profile?.role) || profile?.is_group_owner
    if (!staff && job.assigned_surveyor_id !== user.id) return res.status(403).json({ error: 'Not your survey' })
    const { data: photos } = await sb.from('survey_photos').select('photo_url, room_name, uploaded_at').eq('job_id', jobId).in('room_name', ['Paperwork', 'Sketch']).order('uploaded_at', { ascending: false }).limit(4)
    if (!photos?.length) return res.status(400).json({ error: 'Take a photo of the filled-in sheet first.' })
    const images = []
    for (const p of photos.reverse()) {
      const { data: blob, error } = await sb.storage.from(BUCKET).download(p.photo_url)
      if (error || !blob) continue
      const buf = Buffer.from(await blob.arrayBuffer())
      images.push({ type: 'image', source: { type: 'base64', media_type: p.photo_url.endsWith('.png') ? 'image/png' : 'image/jpeg', data: buf.toString('base64') } })
    }
    if (!images.length) return res.status(400).json({ error: 'Could not open the sheet photos.' })
    const client = new Anthropic({ maxRetries: 2 })
    const msg = await client.messages.create({
      model: 'claude-opus-5', max_tokens: 2500,
      system: 'You read handwritten HUBB Group Property Care damp survey sheets photographed on a phone. Return only JSON, no prose, no code fence. Read carefully; where a tick box is ticked use its key; where handwriting is unclear make your best reading and list it under "unsure". Never invent facts that are not on the sheet. Dates are UK format (day/month/year).',
      messages: [{ role: 'user', content: [...images, { type: 'text', text: `Survey for ${job.customer_name} at ${job.property_address}. These photos are the filled-in paper survey sheet (and possibly a sketch with measurements). Extract everything into this JSON shape:\n${SCHEMA}` }] }],
    })
    const text = msg.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim()
    const jsonText = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
    let read
    try { read = JSON.parse(jsonText) } catch { const m = jsonText.match(/\{[\s\S]*\}/); read = m ? JSON.parse(m[0]) : null }
    if (!read) return res.status(502).json({ error: 'Could not read the sheet. Try a flatter, brighter photo.' })
    await sb.from('audit_log').insert({ job_id: jobId, user_id: user.id, action: 'sheet_scanned', detail: `Paper sheet read into the app (${images.length} photo${images.length > 1 ? 's' : ''})` })
    return res.status(200).json({ ok: true, read, photos: images.length })
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message })
  }
}
