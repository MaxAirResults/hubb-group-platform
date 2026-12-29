import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatGBP } from '../lib/money'
import { fmtDay } from '../lib/dates'

// The guarantee for a works job, where Lewis looks. Issued from the survey job.
export default function GuaranteeCard({ job }) {
  const [g, setG] = useState(undefined)
  useEffect(() => { if (!job.pc_job_id) return; supabase.from('guarantees').select('*').eq('job_id', job.pc_job_id).order('created_at', { ascending: false }).then(({ data }) => setG((data || []).find((x) => x.status === 'issued') || (data || [])[0] || null)) }, [job.pc_job_id])
  if (!job.pc_job_id || g === undefined) return null
  const open = async () => { const { data } = await supabase.storage.from('survey-files').createSignedUrl(g.pdf_path, 120); if (data?.signedUrl) window.open(data.signedUrl, '_blank') }
  return (
    <section className={`rounded-2xl border p-4 ${g?.status === 'issued' ? 'border-status-approved/40 bg-status-approved/10' : 'border-white/10 bg-white/5'}`}>
      <div className="flex items-baseline justify-between"><h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-white">Guarantee</h2>{g?.status === 'issued' && <span className="text-xs font-semibold text-status-approved">Issued</span>}</div>
      {g?.status === 'issued' ? (
        <p className="mt-2 text-sm text-white/80">{g.certificate_number} · {formatGBP(g.guaranteed_value_ex_vat)} of works · {fmtDay(g.commencement_date)} to {fmtDay(g.expiry_date)}{g.ibg_provider ? ` · insurance backed (${g.ibg_provider})` : ''} {g.pdf_path && <button onClick={open} className="ml-2 text-xs underline">PDF</button>}</p>
      ) : (
        <p className="mt-2 text-sm text-white/60">Not issued yet. It is issued from the <Link to={`/office/surveys/job/${job.pc_job_id}`} className="underline">survey job</Link> once the works are complete and the balance is paid. The certificate is {job.works_value ? `for ${formatGBP(job.works_value)} of works` : 'for the works value'}; the scope decides what it covers.</p>
      )}
    </section>
  )
}
