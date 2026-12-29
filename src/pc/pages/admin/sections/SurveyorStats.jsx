import { useMemo, useState } from 'react'
import { gbp } from '../../../lib/pricelist'

const RANGES = [{ key: 'month', label: 'This month' }, { key: '90', label: 'Last 90 days' }, { key: 'year', label: 'This year' }]
const WON = ['accepted', 'works_booked', 'works_in_progress', 'works_complete', 'paid']

// Surveyed → quoted → won, per surveyor. The numbers a sales team is run on.
export default function SurveyorStats({ jobs, quotesByJob, profilesById, surveyData = [] }) {
  const [range, setRange] = useState('90')
  const from = useMemo(() => { const d = new Date(); if (range === 'month') return new Date(d.getFullYear(), d.getMonth(), 1); if (range === 'year') return new Date(d.getFullYear(), 0, 1); d.setDate(d.getDate() - 90); return d }, [range])
  const inRange = (iso) => iso && new Date(iso) >= from
  const completed = useMemo(() => { const m = {}; for (const s of surveyData) if (s.completed_at) m[s.job_id] = s.completed_at; return m }, [surveyData])
  const rows = useMemo(() => Object.values(profilesById).filter((p) => p.role === 'surveyor').map((p) => {
    const theirs = jobs.filter((j) => j.assigned_surveyor_id === p.id)
    const surveyed = theirs.filter((j) => inRange(completed[j.id] || (j.pipeline_stage && j.pipeline_stage !== 'booked' ? j.survey_date : null)))
    const quoted = theirs.filter((j) => { const q = quotesByJob[j.id]; return q && inRange(q.sent_to_customer_at || q.customer_responded_at) })
    const won = theirs.filter((j) => { const q = quotesByJob[j.id]; return WON.includes(j.pipeline_stage) && q && inRange(q.customer_responded_at || j.works_booked_date || j.updated_at) })
    const lost = theirs.filter((j) => j.pipeline_stage === 'lost' && j.close_outcome !== 'no_works' && inRange(j.updated_at))
    const wonValue = won.reduce((t, j) => t + (Number(quotesByJob[j.id]?.total_inc_vat) || 0), 0)
    const closeDays = won.map((j) => { const q = quotesByJob[j.id]; return q?.sent_to_customer_at && q?.customer_responded_at ? (new Date(q.customer_responded_at) - new Date(q.sent_to_customer_at)) / 86400e3 : null }).filter((d) => d != null)
    const open = theirs.filter((j) => ['quote_sent', 'report_sent'].includes(j.pipeline_stage) && !j.close_outcome)
    const openValue = open.reduce((t, j) => t + (Number(quotesByJob[j.id]?.total_inc_vat) || 0), 0)
    const decided = won.length + lost.length
    return { p, surveyed: surveyed.length, quoted: quoted.length, won: won.length, lost: lost.length, winRate: decided ? Math.round((won.length / decided) * 100) : null, avgOrder: won.length ? wonValue / won.length : 0, wonValue, days: closeDays.length ? Math.round(closeDays.reduce((a, b) => a + b, 0) / closeDays.length) : null, open: open.length, openValue }
  }).filter((r) => r.surveyed || r.quoted || r.won || r.open), [jobs, quotesByJob, profilesById, completed, from])
  if (!rows.length) return null
  return (
    <section className="mx-6 mb-8 rounded-2xl border border-white/10 bg-white/[0.03] lg:mx-8">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-white">Surveyors</h2>
        <div className="flex gap-1.5">{RANGES.map((r) => <button key={r.key} onClick={() => setRange(r.key)} className={`rounded-full px-3 py-1 text-xs font-semibold ${range === r.key ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{r.label}</button>)}</div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-white/5 text-[11px] uppercase tracking-wider text-white/50"><tr>
            <th className="px-4 py-2">Surveyor</th><th className="px-3 py-2 text-right">Surveyed</th><th className="px-3 py-2 text-right">Quoted</th><th className="px-3 py-2 text-right">Won</th><th className="px-3 py-2 text-right">Win rate</th><th className="px-3 py-2 text-right">Avg order</th><th className="px-3 py-2 text-right">Won value</th><th className="px-3 py-2 text-right">Days to close</th><th className="px-3 py-2 text-right">Open quotes</th>
          </tr></thead>
          <tbody className="divide-y divide-white/5">
            {rows.map((r) => (
              <tr key={r.p.id}>
                <td className="px-4 py-2.5 font-semibold text-brand-white">{r.p.full_name}</td>
                <td className="px-3 py-2.5 text-right text-white/80">{r.surveyed}</td>
                <td className="px-3 py-2.5 text-right text-white/80">{r.quoted}</td>
                <td className="px-3 py-2.5 text-right text-white/80">{r.won}{r.lost ? <span className="text-white/35"> / {r.lost} lost</span> : ''}</td>
                <td className="px-3 py-2.5 text-right text-white/80">{r.winRate != null ? `${r.winRate}%` : '–'}</td>
                <td className="px-3 py-2.5 text-right text-white/80">{r.won ? gbp(r.avgOrder) : '–'}</td>
                <td className="px-3 py-2.5 text-right font-semibold text-brand-white">{r.won ? gbp(r.wonValue) : '–'}</td>
                <td className="px-3 py-2.5 text-right text-white/80">{r.days != null ? `${r.days}d` : '–'}</td>
                <td className="px-3 py-2.5 text-right text-white/80">{r.open}{r.openValue ? <span className="text-white/45"> · {gbp(r.openValue)}</span> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2 text-[11px] text-white/35">Values inc VAT. Win rate = won ÷ (won + lost); "no works needed" is left out. Days to close = quote sent to customer's yes.</p>
    </section>
  )
}
