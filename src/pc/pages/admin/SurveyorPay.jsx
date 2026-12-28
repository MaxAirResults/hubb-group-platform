import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { worksValueExVat, formatGBP } from '../../lib/money'
import { generatePayStatementPdf } from '../../lib/pdf/payStatementPdf'

const SURVEY_FEE = 150
const COMMISSION_RATE = 0.05

const iso = (d) => d.toISOString().slice(0, 10)
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }

// Surveyor earnings: £150 per completed survey + 5% of the remedial-works value
// (ex VAT, net of any survey-fee credit, excluding IBG) on jobs the customer has PAID for.
export default function SurveyorPay() {
  const { jobs = [], profilesById = {}, surveyData = [] } = useOutletContext()
  const [from, setFrom] = useState(daysAgo(14))
  const [to, setTo] = useState(iso(new Date()))
  const [worksByJob, setWorksByJob] = useState(null)

  // Per job, the "active" quote's works value (furthest-along quote wins).
  useEffect(() => {
    let on = true
    ;(async () => {
      const [{ data: quotes }, { data: lines }] = await Promise.all([
        supabase.from('quotes').select('id, job_id, submitted_for_approval_at, approved_at, sent_to_customer_at, customer_response, created_at'),
        supabase.from('quote_lines').select('quote_id, quantity, unit_price, is_ibg, is_survey_credit'),
      ])
      const linesByQuote = {}
      for (const l of lines || []) (linesByQuote[l.quote_id] || (linesByQuote[l.quote_id] = [])).push(l)
      const wvOf = (q) => worksValueExVat(linesByQuote[q.id] || [])
      const rank = (q) => (q.sent_to_customer_at ? 4 : q.approved_at ? 3 : q.submitted_for_approval_at ? 2 : 1)
      // Commission base per job: sum of the quotes the customer ACCEPTED (handles
      // multi-flat jobs where several went ahead). If none are explicitly marked
      // accepted, fall back to the furthest-along quote so older jobs still count.
      const byJob = {}
      for (const q of quotes || []) (byJob[q.job_id] || (byJob[q.job_id] = [])).push(q)
      const wv = {}
      for (const [jobId, qs] of Object.entries(byJob)) {
        const accepted = qs.filter((q) => q.customer_response === 'accepted')
        if (accepted.length) {
          wv[jobId] = accepted.reduce((s, q) => s + wvOf(q), 0)
        } else {
          const active = qs.slice().sort((a, b) => rank(b) - rank(a) || new Date(b.created_at) - new Date(a.created_at))[0]
          wv[jobId] = active ? wvOf(active) : 0
        }
      }
      if (on) setWorksByJob(wv)
    })()
    return () => { on = false }
  }, [])

  const completedByJob = useMemo(() => {
    const m = {}
    for (const s of surveyData) if (s.completed_at) m[s.job_id] = s.completed_at
    return m
  }, [surveyData])

  const inRange = (dateStr) => dateStr && iso(new Date(dateStr)) >= from && iso(new Date(dateStr)) <= to

  const rows = useMemo(() => {
    const surveyors = Object.values(profilesById).filter((p) => p.role === 'surveyor')
    return surveyors.map((s) => {
      const theirs = jobs.filter((j) => j.assigned_surveyor_id === s.id)
      const surveys = theirs.filter((j) => inRange(completedByJob[j.id]))
      const paid = theirs.filter((j) => inRange(j.payment_received_at))
      const commissionBase = paid.reduce((sum, j) => sum + (worksByJob?.[j.id] || 0), 0)
      const commission = Math.round(commissionBase * COMMISSION_RATE * 100) / 100
      const surveyPay = surveys.length * SURVEY_FEE
      return { s, surveys, paid, commissionBase, commission, surveyPay, total: surveyPay + commission }
    })
  }, [jobs, profilesById, completedByJob, worksByJob, from, to])

  const fmtD = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const periodLabel = `${fmtD(from)} – ${fmtD(to)}`

  function downloadSurveys() {
    const surveyors = rows.map((r) => ({
      name: r.s.full_name,
      items: r.surveys.map((j) => ({ job_number: j.job_number, customer: j.customer_name, date: completedByJob[j.id] })),
      total: r.surveyPay,
    }))
    generatePayStatementPdf({ kind: 'surveys', periodLabel, surveyors }).save(`survey-fees_${from}_to_${to}.pdf`)
  }
  function downloadCommission() {
    const surveyors = rows.map((r) => ({
      name: r.s.full_name,
      items: r.paid.map((j) => ({
        job_number: j.job_number, customer: j.customer_name,
        worksValue: worksByJob?.[j.id] || 0,
        commission: Math.round((worksByJob?.[j.id] || 0) * COMMISSION_RATE * 100) / 100,
      })),
      total: r.commission,
    }))
    generatePayStatementPdf({ kind: 'commission', periodLabel, surveyors }).save(`commission_${from}_to_${to}.pdf`)
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">Surveyor pay</h1>
        <p className="text-sm text-white/50">
          £{SURVEY_FEE} per completed survey + {COMMISSION_RATE * 100}% of paid remedial works (ex VAT, after any survey-fee credit, excl. IBG).
        </p>
      </div>

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="text-xs text-white/50">From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)}
            className="mt-1 block rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-brand-white outline-none focus:border-brand-yellow" />
        </label>
        <label className="text-xs text-white/50">To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)}
            className="mt-1 block rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-brand-white outline-none focus:border-brand-yellow" />
        </label>
        <div className="flex gap-2">
          <button onClick={() => { setFrom(daysAgo(14)); setTo(iso(new Date())) }} className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white/70 hover:bg-white/5">Last 2 weeks</button>
          <button onClick={() => { const d = new Date(); setFrom(iso(new Date(d.getFullYear(), d.getMonth(), 1))); setTo(iso(new Date())) }} className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white/70 hover:bg-white/5">This month</button>
        </div>
      </div>

      {/* Statements for payroll — surveys fortnightly, commission monthly */}
      <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-4">
        <span className="text-sm text-white/60">Download statement for the period above:</span>
        <button onClick={downloadSurveys} className="rounded-lg bg-brand-yellow px-3 py-2 text-xs font-bold text-brand-black">↓ Survey fees (fortnightly)</button>
        <button onClick={downloadCommission} className="rounded-lg bg-brand-yellow px-3 py-2 text-xs font-bold text-brand-black">↓ Commission (monthly)</button>
        <span className="text-xs text-white/40">Tip: “Last 2 weeks” for survey fees, “This month” for commission.</span>
      </div>

      {worksByJob === null ? (
        <p className="text-white/50">Loading…</p>
      ) : (
        <div className="space-y-4">
          {rows.length === 0 && <p className="text-white/50">No surveyors found.</p>}
          {rows.map(({ s, surveys, paid, commissionBase, commission, surveyPay, total }) => (
            <div key={s.id} className="rounded-xl border border-white/10 bg-white/5 p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold text-brand-white">{s.full_name}</h2>
                <span className="text-2xl font-extrabold text-brand-yellow">{formatGBP(total)}</span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg bg-white/5 p-3">
                  <p className="text-xs text-white/40">Surveys completed</p>
                  <p className="text-lg font-bold text-brand-white">{surveys.length} × £{SURVEY_FEE} = {formatGBP(surveyPay)}</p>
                </div>
                <div className="rounded-lg bg-white/5 p-3">
                  <p className="text-xs text-white/40">Commission ({COMMISSION_RATE * 100}% of {formatGBP(commissionBase)} paid works)</p>
                  <p className="text-lg font-bold text-brand-white">{formatGBP(commission)} <span className="text-xs font-normal text-white/40">· {paid.length} paid job{paid.length === 1 ? '' : 's'}</span></p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
