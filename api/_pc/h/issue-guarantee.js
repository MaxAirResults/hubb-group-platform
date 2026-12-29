import { admin, requireStaff } from '../lib/supabaseAdmin.js'
import { evaluateGates, buildGuaranteeDraft } from '../../../src/pc/lib/guarantee.js'
import { generateGuaranteePdf } from '../../../src/pc/lib/pdf/guaranteePdf.js'

// Issue a guarantee for a job. Office/manager only. Re-checks every gate
// server-side (never trusts the client), snapshots the current data, reserves
// an atomic certificate number, and writes the immutable 'issued' row.
// The PDF render + pdf_path is wired in Stage 3.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  let profile
  try {
    profile = await requireStaff(req.headers.authorization)
  } catch (e) {
    return res.status(e.status || 401).json({ error: e.message })
  }

  const { jobId, quoteId, hasManufacturerGuarantee, manufacturerProvider, manufacturerRef, ibg } = req.body || {}
  if (!jobId) return res.status(400).json({ error: 'jobId required' })

  const sb = admin()
  try {
    const [{ data: job }, { data: survey }, { data: allQuotes }, { data: settings }] =
      await Promise.all([
        sb.from('survey_jobs').select('*').eq('id', jobId).maybeSingle(),
        sb.from('survey_data').select('*').eq('job_id', jobId).maybeSingle(),
        sb.from('quotes').select('*').eq('job_id', jobId).order('created_at', { ascending: true }),
        sb.from('pc_settings').select('*').eq('id', true).maybeSingle(),
      ])
    if (!job) return res.status(404).json({ error: 'Job not found' })

    // A job may hold several quotes. Guarantee the specified one, else the quote
    // that is furthest along the workflow (approved/sent wins), newest breaking ties.
    const quotes = allQuotes ?? []
    const rank = (q) =>
      q.sent_to_customer_at ? 4 : q.approved_at ? 3 : q.submitted_for_approval_at ? 2 : 1
    const quote = quoteId
      ? quotes.find((q) => q.id === quoteId)
      : [...quotes].sort((a, b) => rank(b) - rank(a) || new Date(b.created_at) - new Date(a.created_at))[0]
    const { data: lines } = quote
      ? await sb.from('quote_lines').select('*').eq('quote_id', quote.id)
      : { data: [] }
    const { data: existingIssued } = await sb
      .from('guarantees').select('id').eq('job_id', jobId).eq('status', 'issued').maybeSingle()

    // Hard gate — no override.
    const gate = evaluateGates({ job, survey, lines, settings, existingIssued })
    if (!gate.ok) return res.status(409).json({ error: 'Cannot issue guarantee', blockers: gate.blockers })
    if (!survey || !quote) {
      return res.status(409).json({ error: 'Cannot issue guarantee', blockers: ['Survey or quote is missing.'] })
    }

    const draft = buildGuaranteeDraft({
      job, survey, lines, settings,
      hasManufacturerGuarantee, manufacturerProvider, manufacturerRef, ibg,
    })
    if (!draft.commencement_date || !draft.expiry_date || !draft.guaranteed_items.length) {
      return res.status(409).json({
        error: 'Cannot issue guarantee',
        blockers: ['Commencement/expiry dates or guaranteed items could not be computed.'],
      })
    }

    // Atomic certificate number (counter row is locked in the function).
    const { data: certNo, error: numErr } = await sb.rpc('next_certificate_number')
    if (numErr) throw numErr

    const now = new Date().toISOString()
    const { data: created, error: insErr } = await sb
      .from('guarantees')
      .insert({
        job_id: jobId,
        survey_id: survey.id,
        quote_id: quote.id,
        certificate_number: certNo,
        ...draft,
        status: 'issued',
        issued_at: now,
        issued_by: profile.id,
      })
      .select()
      .single()
    if (insErr) throw insErr

    // Render the certificate PDF (jsPDF runs in Node) and store it once.
    const doc = generateGuaranteePdf(created, {
      jobNumber: job.job_number,
      quoteNumber: quote.quote_number,
      issuedByName: profile.full_name,
    })
    const pdfPath = `guarantees/${created.id}.pdf`
    const { error: upErr } = await sb.storage
      .from('survey-files')
      .upload(pdfPath, Buffer.from(doc.output('arraybuffer')), {
        contentType: 'application/pdf',
        upsert: true,
      })
    if (upErr) throw upErr
    await sb.from('guarantees').update({ pdf_path: pdfPath }).eq('id', created.id)

    await sb.from('audit_log').insert({
      job_id: jobId,
      user_id: profile.id,
      action: 'guarantee_issued',
      detail: `Guarantee ${certNo} issued`,
    })

    return res.status(200).json({ ok: true, guarantee: { ...created, pdf_path: pdfPath } })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}
