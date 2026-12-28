import { useState } from 'react'
import { useStore } from '../../data/store'
import { monthStats } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { todayISO, monthStart, monthEnd, addMonths, fmtMonth } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Button, Stat, Empty } from '../../components/ui'

// The month, added up. Everything here is derived from jobs, invoices and
// pay items - there is nothing to maintain.
export default function Insights() {
  const s = useStore()
  const { division, isAll, divisionId } = useDivision()
  const [month, setMonth] = useState(monthStart(todayISO()))
  const scope = isAll ? null : divisionId
  const m = monthStats(s, scope, month, monthEnd(month))
  const marginPct = m.billed ? Math.round((m.margin / m.billed) * 100) : 0
  const last6 = Array.from({ length: 6 }, (_, i) => addMonths(month, -(5 - i))).map((mo) => ({ mo, ...monthStats(s, scope, mo, monthEnd(mo)) }))

  return (
    <>
      <PageHeader title="Insights" subtitle={isAll ? 'Every division' : division.name}
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
            <Button variant="subtle" size="sm" onClick={() => setMonth(addMonths(month, -1))}>←</Button>
            <span className="px-2 text-sm font-semibold text-white">{fmtMonth(month)}</span>
            <Button variant="subtle" size="sm" onClick={() => setMonth(addMonths(month, 1))}>→</Button>
          </div>
        } />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Billed, ex VAT" value={formatGBP(m.billed)} hint={`${m.jobs} reports submitted · avg ${formatGBP(m.avgInvoice)}`} accent />
        <Stat label="Collected" value={formatGBP(m.paid)} hint={m.outstanding ? `${formatGBP(m.outstanding)} still outstanding` : 'Nothing outstanding'} />
        <Stat label="Engineer pay" value={formatGBP(m.engineerPay)} hint={`${m.hours} hr on site · materials ${formatGBP(m.matsCost)} at cost`} />
        <Stat label="Gross margin" value={formatGBP(m.margin)} hint={`${marginPct}% of billed`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <div className="border-b border-white/10 px-5 py-3"><h2 className="text-sm font-bold text-white">By engineer</h2></div>
          {m.byEngineer.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-[11px] font-semibold uppercase tracking-wider text-white/35">
                <th className="px-5 py-2 text-left">Engineer</th><th className="px-2 py-2 text-right">Jobs</th><th className="px-2 py-2 text-right">Hours</th><th className="px-2 py-2 text-right">Billed</th><th className="px-2 py-2 text-right">Pay</th><th className="px-5 py-2 text-right">Margin</th>
              </tr></thead>
              <tbody>
                {m.byEngineer.map((e) => (
                  <tr key={e.person?.id} className="border-t border-white/5">
                    <td className="px-5 py-2.5 font-semibold text-white">{e.person?.full_name}</td>
                    <td className="px-2 py-2.5 text-right tabular text-white/70">{e.jobs}</td>
                    <td className="px-2 py-2.5 text-right tabular text-white/70">{e.hours}</td>
                    <td className="px-2 py-2.5 text-right tabular text-white/70">{formatGBP(e.billed)}</td>
                    <td className="px-2 py-2.5 text-right tabular text-white/70">{formatGBP(e.pay)}</td>
                    <td className="accent px-5 py-2.5 text-right font-bold tabular">{formatGBP(e.billed - e.pay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No reports submitted in {fmtMonth(month)}.</Empty>}
        </Card>

        <Card className="xl:col-span-2">
          <div className="border-b border-white/10 px-5 py-3"><h2 className="text-sm font-bold text-white">Last six months</h2></div>
          <table className="w-full text-sm">
            <thead><tr className="text-[11px] font-semibold uppercase tracking-wider text-white/35">
              <th className="px-5 py-2 text-left">Month</th><th className="px-2 py-2 text-right">Jobs</th><th className="px-2 py-2 text-right">Billed</th><th className="px-5 py-2 text-right">Margin</th>
            </tr></thead>
            <tbody>
              {last6.map((r) => (
                <tr key={r.mo} className={`border-t border-white/5 ${r.mo === month ? 'bg-white/[0.04]' : ''}`}>
                  <td className="px-5 py-2.5 text-white/80">{fmtMonth(r.mo).replace(/ \d{4}$/, '')}</td>
                  <td className="px-2 py-2.5 text-right tabular text-white/60">{r.jobs}</td>
                  <td className="px-2 py-2.5 text-right tabular text-white/80">{formatGBP(r.billed)}</td>
                  <td className="px-5 py-2.5 text-right tabular text-white/60">{formatGBP(r.margin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-5 py-3 text-[11px] text-white/35">{m.gas} tracer gas job{m.gas === 1 ? '' : 's'} this month · {m.booked} bookings in the diary.</p>
        </Card>
      </div>
    </>
  )
}
