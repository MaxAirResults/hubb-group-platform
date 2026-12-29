import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import CloseBoard from '../../components/CloseBoard'
import { isOpenQuote } from '../../lib/close'

// The surveyor's own quotes to close, on the phone.
export default function MyQuotes() {
  const { jobs = [], reload } = useOutletContext()
  const open = useMemo(() => jobs.filter(isOpenQuote), [jobs])
  const [quotesByJob, setQ] = useState({})
  useEffect(() => {
    if (!open.length) return
    supabase.from('quotes').select('id, job_id, engine, total_inc_vat, sent_to_customer_at, customer_responded_at, created_at').in('job_id', open.map((j) => j.id)).order('created_at', { ascending: false })
      .then(({ data }) => { const m = {}; for (const q of data || []) if (!m[q.job_id] || (q.sent_to_customer_at && !m[q.job_id].sent_to_customer_at)) m[q.job_id] = q; setQ(m) })
  }, [open])
  return (
    <div className="mx-auto max-w-md">
      <div className="px-5 pt-6"><h1 className="text-2xl font-extrabold text-brand-white">My quotes</h1><p className="text-xs text-white/50">Log every call. Set the next date. Won takes you to the order form.</p></div>
      <CloseBoard jobs={open} quotesByJob={quotesByJob} onChanged={reload} jobLink={(j) => `/pc/surveyor/job/${j.id}`} />
    </div>
  )
}
