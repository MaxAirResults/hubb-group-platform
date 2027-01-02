import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { worksValueExVat, formatGBP } from '../../lib/money'

// Fallback when a surveyor has no rule saved yet.
// weekly_rate is for anyone whose basic should be paid from the app; salaried staff keep it at 0 (payroll).
const DEFAULT_RULE = { weekly_rate: 0, per_survey: 150, commission_pct: 5 }

const iso = (d) => d.toISOString().slice(0, 10)
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }

// Surveyor earnings, per the rules Max set (29 Dec 2026):
//   weekly rate (David £500) + per paid survey completed (Terry/Graham £150) + commission %
//   of the remedial works value ex VAT after discounts, paid when the customer's BALANCE is paid.
export default function SurveyorPay() {
  const { jobs = [], profilesById = {}, surveyData = [] } = useOutletContext()
  const [from, setFrom] = useState(daysAgo(14))
  const [to, setTo] = useState(iso(new Date()))
  const [worksByJob, setWorksByJob] = useState(null)
  const [rules, setRules] = useState({})
  const [rulesOk, setRulesOk] = useState(true)
  const loadRules = () => supabase.from('surveyor_pay_rules').select('*').then(({ data, error }) => { if (error) setRulesOk(false); else setRules(Object.fromEntries((data || []).map((r) => [r.profile_id, r]))) })
  useEffect(() => { loadRules() }, [])
  const ruleFor = (id) => ({ ...DEFAULT_RULE, ...(rules[id] || {}) })
  const saveRule = async (id, patch) => {
    const next = { profile_id: id, ...ruleFor(id), ...patch }; delete next.updated_at
    const { error } = await supabase.from('surveyor_pay_rules').upsert(next, { onConflict: 'profile_id' })
    if (!error) setRules({ ...rules, [id]: next })
  }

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
      // The works job carries the value the customer actually agreed (ex VAT, after discounts). Prefer it.
      const { data: works } = await supabase.from('jobs').select('pc_job_id, works_value').not('pc_job_id', 'is', null)
      for (const w of works || []) if (w.works_value != null) wv[w.pc_job_id] = Number(w.works_value)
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
      const rule = ruleFor(s.id)
      const theirs = jobs.filter((j) => j.assigned_surveyor_id === s.id)
      // Per-survey pay is for paid surveys only; free surveys are covered by the weekly rate.
      const surveys = theirs.filter((j) => j.survey_type !== 'free' && inRange(completedByJob[j.id]))
      const paid = theirs.filter((j) => inRange(j.payment_received_at))
      const commissionBase = paid.reduce((sum, j) => sum + (worksByJob?.[j.id] || 0), 0)
      const commission = Math.round(commissionBase * (Number(rule.commission_pct) / 100) * 100) / 100
      const surveyPay = surveys.length * Number(rule.per_survey)
      const days = Math.max(0, Math.round((new Date(to) - new Date(from)) / 86400e3) + 1)
      const weeks = Math.round((days / 7) * 100) / 100
      const weeklyPay = Math.round(weeks * Number(rule.weekly_rate) * 100) / 100
      return { s, rule, surveys, paid, commissionBase, commission, surveyPay, weeks, weeklyPay, total: weeklyPay + surveyPay + commission }
    })
  }, [jobs, profilesById, completedByJob, worksByJob, from, to, rules])

  const fmtD = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const periodLabel = `${fmtD(from)} – ${fmtD(to)}`

  async function downloadSurveys() {
    const surveyors = rows.map((r) => ({
      name: r.s.full_name,
      items: [...(r.weeklyPay ? [{ job_number: 'Weekly rate', customer: `${r.weeks} week${r.weeks === 1 ? '' : 's'} × ${formatGBP(r.rule.weekly_rate)}`, date: to }] : []), ...r.surveys.map((j) => ({ job_number: j.job_number, customer: j.customer_name, date: completedByJob[j.id] }))],
      total: r.surveyPay + r.weeklyPay,
    }))
    (await import('../../lib/pdf/payStatementPdf')).generatePayStatementPdf({ kind: 'surveys', periodLabel, surveyors }).save(`survey-fees_${from}_to_${to}.pdf`)
  }
  async function downloadCommission() {
    const surveyors = rows.map((r) => ({
      name: r.s.full_name,
      items: r.paid.map((j) => ({
        job_number: j.job_number, customer: j.customer_name,
        worksValue: worksByJob?.[j.id] || 0,
        commission: Math.round((worksByJob?.[j.id] || 0) * (Number(r.rule.commission_pct) / 100) * 100) / 100,
      })),
      total: r.commission,
    }))
    (await import('../../lib/pdf/payStatementPdf')).generatePayStatementPdf({ kind: 'commission', periodLabel, surveyors }).save(`commission_${from}_to_${to}.pdf`)
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">Surveyor pay</h1>
        <p className="text-sm text-white/50">Salaried surveyors are paid their basic through payroll, so only commission shows here. Self-employed surveyors get a fee per paid survey completed. Everyone gets commission on remedial works (ex VAT, after discounts) once the customer's balance is paid. Rules are per surveyor below.</p>
        {!rulesOk && <p className="mt-2 rounded-lg bg-status-pending/15 px-3 py-2 text-sm text-status-pending">Pay rules table not set up yet (run migration 037). Showing the old default: £150 a survey + 5%.</p>}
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
          {rows.map(({ s, rule, surveys, paid, commissionBase, commission, surveyPay, weeks, weeklyPay, total }) => (
            <div key={s.id} className="rounded-xl border border-white/10 bg-white/5 p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold text-brand-white">{s.full_name}</h2>
                <span className="text-2xl font-extrabold text-brand-yellow">{formatGBP(total)}</span>
              </div>
              {rulesOk && <div className="mt-2 flex flex-wrap gap-3 text-xs text-white/60">
                <RuleField label="£ a week" value={rule.weekly_rate} onSave={(v) => saveRule(s.id, { weekly_rate: v })} />
                <RuleField label="£ per paid survey" value={rule.per_survey} onSave={(v) => saveRule(s.id, { per_survey: v })} />
                <RuleField label="% commission" value={rule.commission_pct} onSave={(v) => saveRule(s.id, { commission_pct: v })} />
              </div>}
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-white/5 p-3">
                  <p className="text-xs text-white/40">Weekly rate</p>
                  <p className="text-lg font-bold text-brand-white">{Number(rule.weekly_rate) ? `${weeks} wk × ${formatGBP(rule.weekly_rate)} = ${formatGBP(weeklyPay)}` : '–'}</p>
                </div>
                <div className="rounded-lg bg-white/5 p-3">
                  <p className="text-xs text-white/40">Paid surveys completed</p>
                  <p className="text-lg font-bold text-brand-white">{Number(rule.per_survey) ? `${surveys.length} × ${formatGBP(rule.per_survey)} = ${formatGBP(surveyPay)}` : `${surveys.length} (no fee)`}</p>
                </div>
                <div className="rounded-lg bg-white/5 p-3">
                  <p className="text-xs text-white/40">Commission ({Number(rule.commission_pct)}% of {formatGBP(commissionBase)} works, balance paid)</p>
                  <p className="text-lg font-bold text-brand-white">{formatGBP(commission)} <span className="text-xs font-normal text-white/40">· {paid.length} job{paid.length === 1 ? '' : 's'}</span></p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// A pay rule you click to change. Saves on blur or Enter.
function RuleField({ label, value, onSave }) {
  const [v, setV] = useState(String(value ?? ''))
  useEffect(() => { setV(String(value ?? '')) }, [value])
  return <label className="flex items-center gap-1">{label}<input type="number" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => Number(v) !== Number(value) && onSave(Number(v) || 0)} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} className="w-20 rounded border border-white/15 bg-neutral-900 px-2 py-1 text-right text-brand-white outline-none focus:border-brand-yellow" /></label>
}
