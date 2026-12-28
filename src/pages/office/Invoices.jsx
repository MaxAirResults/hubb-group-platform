import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore, markPaid, remindInvoice } from '../../data/store'
import { invoiceList } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { useAuth } from '../../context/AuthContext'
import { fmtWhen } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, PageHeader, Button, Pill, Stat, Empty } from '../../components/ui'

// Every invoice the system has raised. Unpaid ones are what the office
// chases - a paid one has already sent its report and released the pay.
export default function Invoices() {
  const s = useStore()
  const { profile } = useAuth()
  const { division, isAll, divisionId } = useDivision()
  const [filter, setFilter] = useState('unpaid')
  const [search, setSearch] = useState('')
  const all = invoiceList(s, isAll ? null : divisionId)
  const unpaid = all.filter((i) => i.status === 'raised')
  const overdue = unpaid.filter((i) => i.overdue)
  const needle = search.trim().toLowerCase()
  const hit = (i) => !needle || [i.job?.customer_name, i.job?.postcode, i.job?.job_number, i.number, i.ghl_invoice_number, i.job?.address].some((x) => String(x || '').toLowerCase().includes(needle))
  const list = all.filter((i) => hit(i) && (needle || filter === 'all' || (filter === 'unpaid' ? i.status === 'raised' : filter === 'overdue' ? i.overdue : i.status === 'paid')))
  const sum = (arr) => arr.reduce((t, i) => t + i.totals.total, 0)

  return (
    <>
      <PageHeader title="Invoices" subtitle={isAll ? 'Every division' : `${division.name} - raised automatically when the engineer submits`} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Outstanding" value={formatGBP(sum(unpaid))} hint={`${unpaid.length} unpaid`} accent />
        <Stat label="Overdue (7+ days)" value={formatGBP(sum(overdue))} hint={overdue.length ? `${overdue.length} to chase` : 'None'} />
        <Stat label="Paid this month" value={formatGBP(sum(all.filter((i) => i.status === 'paid' && (i.paid_at || '').slice(0, 7) === new Date().toISOString().slice(0, 7))))} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {[['unpaid', `Unpaid ${unpaid.length}`], ['overdue', `Overdue ${overdue.length}`], ['paid', 'Paid'], ['all', 'All']].map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${filter === k && !needle ? 'accent-bg border-transparent text-black' : 'border-white/15 text-white/60 hover:bg-white/5'}`}>{l}</button>
        ))}
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a name, postcode, job or invoice number" aria-label="Search invoices"
          className="ml-auto w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none sm:w-80" />
        {needle && <span className="text-xs text-white/40">{list.length} found across paid and unpaid</span>}
      </div>

      <Card>
        <div className="hidden items-center gap-4 border-b border-white/10 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-white/35 md:flex">
          <span className="w-28">Invoice</span><span className="flex-1">Customer</span><span className="w-28">Raised</span><span className="w-16 text-right">Age</span><span className="w-24 text-right">Total</span><span className="w-24 text-right">Status</span><span className="w-56 text-right">Actions</span>
        </div>
        {list.length ? list.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-4 border-b border-white/5 px-5 py-3.5 last:border-0">
            <Link to={`/doc/invoice/${i.job_id}/${i.id}`} className="accent w-28 text-sm font-semibold hover:underline">{i.number}{i.dayLabel && <span className="block text-[11px] font-normal text-white/40">{i.dayLabel}</span>}{i.ghl_invoice_number && <span className="block text-[11px] font-normal text-white/40">GHL {i.ghl_invoice_number}{i.ghl_status === 'sent' ? ' · sent' : i.ghl_status ? ` · ${i.ghl_status.replace('_', ' ')}` : ''}</span>}</Link>
            <Link to={`/office/job/${i.job_id}`} className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-white">{i.job?.customer_name}</p>
              <p className="truncate text-xs text-white/40">{i.job?.job_number} · {i.job?.postcode}{isAll ? ` · ${i.division?.name}` : ''}</p>
            </Link>
            <span className="w-28 text-xs text-white/50">{fmtWhen(i.raised_at)}</span>
            <span className={`w-16 text-right text-xs tabular ${i.overdue ? 'text-red-300' : 'text-white/50'}`}>{i.status === 'raised' ? `${i.days}d` : ''}</span>
            <span className="w-24 text-right text-sm font-bold tabular text-white">{formatGBP(i.totals.total)}</span>
            <span className="w-24 text-right">
              {i.status === 'paid' ? <Pill tone="green">Paid{i.paid_via ? ` · ${i.paid_via}` : ''}</Pill> : i.overdue ? <Pill tone="red">Overdue</Pill> : <Pill tone="amber">Unpaid</Pill>}
            </span>
            <span className="flex w-56 justify-end gap-2">
              {i.status === 'raised' && <>
                {i.ghl_invoice_id ? <span className="text-xs text-white/35" title="The customer pays through the link in GHL's invoice email and text">Pay link in GHL</span> : <span className="text-xs text-amber-200/70" title="Not in GHL yet - press Send reminder to create and send it there">Not sent from GHL</span>}
                <Button size="sm" variant="ghost" onClick={() => remindInvoice(i.id, profile.id)} title={i.ghl_invoice_id ? 'GHL sends the invoice again by email and text' : 'Creates the invoice in GHL and sends it from there'}>Send reminder</Button>
                <Button size="sm" variant="ghost" onClick={() => markPaid(i.id, profile.id, 'manual')} title="Bank transfer or card machine received">Mark as paid</Button>
              </>}
              {i.status === 'paid' && (i.job?.status === 'report_sent' ? <Link to={`/doc/report/${i.job_id}`} className="text-xs text-white/50 hover:text-white">Report sent →</Link> : <span className="text-xs text-white/35">Report held until the job is done and paid</span>)}
            </span>
          </div>
        )) : <Empty>Nothing here.</Empty>}
      </Card>
      <p className="mt-4 text-xs text-white/40">
        A job booked through GHL is invoiced in GHL Invoicing: GHL emails and texts the customer its invoice with a Pay now link, and a payment
        there marks it paid here within a minute. A bank transfer or card machine payment is marked paid by hand here and GHL is told. A multi-day job is invoiced
        every day unless the office agreed one invoice at the end; the engineer's pay for that day releases on payment, and the report emails
        itself once the job is complete and every invoice is paid.
      </p>
    </>
  )
}
