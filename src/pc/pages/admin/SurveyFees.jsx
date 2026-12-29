import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { pipelineStage } from '../../lib/pipeline'

// Clear view of who has paid their survey fee and who has not. The fee becomes
// relevant once the survey has happened (or a payment request has gone out).
const SURVEY_DONE = new Set(['surveyed', 'survey_paid', 'report_sent', 'quote_requested', 'quote_sent', 'accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid'])
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

const feeOf = (j) => `£${((j.survey_fee_ex_vat != null ? Number(j.survey_fee_ex_vat) : 399) * 1.2).toFixed(2)}${j.survey_fee_note ? ` (${j.survey_fee_note})` : ''}`

export default function SurveyFees() {
  const [jobs, setJobs] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const navigate = useNavigate()

  async function load() {
    setLoading(true)
    const { data } = await supabase
      .from('survey_jobs')
      .select('id, job_number, customer_name, property_postcode, survey_date, survey_fee_paid_at, report_payment_requested_at, pipeline_stage, status, survey_type, survey_fee_ex_vat, survey_fee_note')
      .neq('survey_type', 'free')
      .order('survey_date', { ascending: false, nullsFirst: false })
    setJobs(data || [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const { unpaid, paid } = useMemo(() => {
    const relevant = jobs.filter((j) => {
      if (j.status === 'cancelled') return false
      return j.survey_fee_paid_at || j.report_payment_requested_at || SURVEY_DONE.has(pipelineStage(j))
    })
    return {
      unpaid: relevant.filter((j) => !j.survey_fee_paid_at).sort((a, b) => (a.report_payment_requested_at ? 0 : 1) - (b.report_payment_requested_at ? 0 : 1)),
      paid: relevant.filter((j) => j.survey_fee_paid_at),
    }
  }, [jobs])

  async function markPaid(job) {
    if (!window.confirm(`Mark ${job.customer_name}'s survey fee as paid?`)) return
    setBusyId(job.id)
    const now = new Date().toISOString()
    const patch = { survey_fee_paid_at: now, updated_at: now }
    if (!SURVEY_DONE.has(pipelineStage(job)) || pipelineStage(job) === 'surveyed') patch.pipeline_stage = 'survey_paid'
    await supabase.from('survey_jobs').update(patch).eq('id', job.id)
    await supabase.from('audit_log').insert({ job_id: job.id, user_id: null, action: 'survey_fee_marked_paid', detail: 'Survey fee marked paid (Survey Fees page)' })
    setBusyId(null)
    load()
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">Survey Fees</h1>
        <p className="text-sm text-white/50">Who has paid their survey fee and who still owes it. Standard fee £478.80 inc VAT; a different amount shows against the job.</p>
      </div>

      {loading ? (
        <p className="text-sm text-white/40">Loading…</p>
      ) : (
        <div className="space-y-8">
          <section>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-brand-yellow">Awaiting payment</h2>
              <span className="rounded-full bg-brand-yellow/20 px-2 py-0.5 text-xs font-bold text-brand-yellow">{unpaid.length}</span>
            </div>
            {!unpaid.length ? (
              <p className="rounded-xl border border-white/10 bg-white/5 p-5 text-sm text-white/50">Nothing outstanding — every completed survey has been paid. 🎉</p>
            ) : (
              <div className="space-y-2">
                {unpaid.map((j) => (
                  <div key={j.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-yellow/30 bg-neutral-900 p-4">
                    <button onClick={() => navigate(`/office/surveys/job/${j.id}`)} className="min-w-0 flex-1 text-left">
                      <p className="font-bold text-brand-white">{j.customer_name} <span className="text-xs font-normal text-white/40">{j.property_postcode}</span></p>
                      <p className="text-xs text-white/50">
                        {j.job_number} · Surveyed {fmt(j.survey_date) || '—'}
                        {j.report_payment_requested_at ? ` · Requested ${fmt(j.report_payment_requested_at)}` : ' · Not requested yet'}
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      {!j.report_payment_requested_at && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-white/50">To request</span>}
                      <button onClick={() => markPaid(j)} disabled={busyId === j.id} className="rounded-lg border border-status-approved/50 px-3 py-1.5 text-xs font-bold text-status-approved disabled:opacity-40">Mark paid</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-status-approved">Paid</h2>
              <span className="rounded-full bg-status-approved/20 px-2 py-0.5 text-xs font-bold text-status-approved">{paid.length}</span>
            </div>
            {!paid.length ? (
              <p className="text-sm text-white/40">None yet.</p>
            ) : (
              <div className="space-y-1.5">
                {paid.map((j) => (
                  <button key={j.id} onClick={() => navigate(`/office/surveys/job/${j.id}`)} className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-neutral-900/50 p-3 text-left hover:bg-neutral-900">
                    <p className="font-semibold text-white/80">{j.customer_name} <span className="text-xs font-normal text-white/40">{j.job_number}</span></p>
                    <span className="text-xs font-semibold text-status-approved">Paid {fmt(j.survey_fee_paid_at)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
