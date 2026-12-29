import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { gbp } from '../../../lib/pricelist'
import { useOutletContext } from 'react-router-dom'
import CloseBoard from '../../../components/CloseBoard'
import { isOpenQuote, bucketOf } from '../../../lib/close'
import { SectionHeader, Stat, useTab } from './Tabs'

const TABS = [{ key: 'all', label: 'All quotes' }, { key: 'free', label: 'Free surveys' }, { key: 'paid', label: 'Paid surveys' }]

// Every open quote, who is chasing it, and what happens next.
export default function CloseHub() {
  const { jobs = [], quotesByJob = {}, profilesById = {}, reload } = useOutletContext()
  const [tab, setTab] = useTab(TABS)
  const open = useMemo(() => jobs.filter(isOpenQuote).filter((j) => tab === 'all' || (tab === 'free' ? j.survey_type === 'free' : j.survey_type !== 'free')), [jobs, tab])
  const counts = useMemo(() => { const c = {}; for (const j of open) { const b = bucketOf(j, quotesByJob[j.id]); c[b] = (c[b] || 0) + 1 } return c }, [open, quotesByJob])
  return (
    <>
      <SectionHeader title="Quotes to close" subtitle="The surveyor chases first. From a week in, anyone can step in. Nothing is lost until someone says so." tabs={TABS} tab={tab} onTab={setTab} />
      <div className="grid grid-cols-2 gap-3 px-6 pt-5 sm:grid-cols-5 lg:px-8">
        <Stat label="Fresh" value={counts.fresh || 0} />
        <Stat label="Chasing" value={counts.chasing || 0} />
        <Stat label="Parked" value={counts.parked || 0} />
        <Stat label="Help needed" value={counts.help || 0} />
        <Stat label="Stale" value={counts.stale || 0} />
      </div>
      <DiscountRequests jobs={jobs} profilesById={profilesById} />
      <CloseBoard jobs={open} quotesByJob={quotesByJob} profilesById={profilesById} team onChanged={reload} jobLink={(j) => `/office/surveys/jobs/${j.id}`} />
    </>
  )
}


// Below-lowest discounts waiting for a yes or no.
function DiscountRequests({ jobs, profilesById }) {
  const [rows, setRows] = useState([])
  const [note, setNote] = useState({})
  const [busy, setBusy] = useState('')
  const load = () => supabase.from('quotes').select('id, job_id, quote_number, discount_ex_vat, discount_reason, discount_requested_by, discount_requested_at, subtotal, total_inc_vat').eq('discount_status', 'pending').order('discount_requested_at').then(({ data }) => setRows(data || []))
  useEffect(() => { load() }, [])
  const decide = async (q, decision) => {
    setBusy(q.id)
    const { data: { session } } = await supabase.auth.getSession()
    await fetch('/api/pc/quote-discount', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ quoteId: q.id, action: 'decide', decision, note: note[q.id] || '' }) })
    setBusy(''); load()
  }
  if (!rows.length) return null
  return (
    <div className="mx-4 mt-5 rounded-2xl border border-status-pending/40 bg-status-pending/10 p-4 lg:mx-8">
      <h2 className="text-sm font-extrabold uppercase tracking-wider text-status-pending">Discounts below the lowest price · {rows.length} waiting for Lewis</h2>
      <div className="mt-3 divide-y divide-white/10">
        {rows.map((q) => { const j = jobs.find((x) => x.id === q.job_id); return (
          <div key={q.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-bold text-brand-white">{j?.customer_name || q.quote_number} <span className="text-xs font-normal text-white/50">{q.quote_number}</span></p>
              <p className="text-xs text-white/60">{gbp(q.discount_ex_vat)} ex VAT off{q.discount_reason ? ` · ${q.discount_reason}` : ''} · asked by {(profilesById[q.discount_requested_by]?.full_name || 'surveyor').split(' ')[0]} {q.discount_requested_at ? new Date(q.discount_requested_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''} · quote now {gbp(q.total_inc_vat)} inc VAT</p>
            </div>
            <input value={note[q.id] || ''} onChange={(e) => setNote({ ...note, [q.id]: e.target.value })} placeholder="Note back (optional)" className="w-48 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-brand-white outline-none" />
            <button disabled={busy === q.id} onClick={() => decide(q, 'approve')} className="rounded-lg bg-status-approved px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Approve</button>
            <button disabled={busy === q.id} onClick={() => decide(q, 'decline')} className="rounded-lg border border-status-declined/50 px-3 py-1.5 text-xs font-bold text-status-declined disabled:opacity-50">Decline</button>
          </div>
        ) })}
      </div>
    </div>
  )
}
