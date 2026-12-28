import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import Spinner from '../../components/Spinner'
import { generateGuaranteeTermsPdf } from '../../lib/pdf/guaranteeTermsPdf'

const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const BUCKET = 'survey-files'

// Signed URL for a certificate PDF; `download` names the saved file cleanly.
async function certUrl(r, forDownload) {
  if (!r.pdf_path) return null
  const opts = forDownload
    ? { download: `${(r.customer_name || 'Customer').replace(/[\\/:*?"<>|]+/g, '').trim()} - Guarantee ${r.certificate_number}.pdf` }
    : undefined
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(r.pdf_path, 120, opts)
  return data?.signedUrl || null
}

export default function Guarantees() {
  const navigate = useNavigate()
  const [rows, setRows] = useState(null)
  const [filter, setFilter] = useState('issued') // issued | expiring | void | all
  const [q, setQ] = useState('')

  useEffect(() => {
    supabase
      .from('guarantees')
      .select('id, job_id, certificate_number, customer_name, property_address, status, commencement_date, expiry_date, guaranteed_value_ex_vat, transferred_to, pdf_path')
      .order('created_at', { ascending: false })
      .then(({ data }) => setRows(data || []))
  }, [])

  const filtered = useMemo(() => {
    if (!rows) return []
    const in12 = new Date(); in12.setMonth(in12.getMonth() + 12)
    const term = q.trim().toLowerCase()
    return rows.filter((r) => {
      if (filter === 'issued' && r.status !== 'issued') return false
      if (filter === 'void' && r.status !== 'void') return false
      if (filter === 'expiring') {
        if (r.status !== 'issued' || !r.expiry_date) return false
        if (new Date(r.expiry_date) > in12) return false
      }
      if (term) {
        const hay = `${r.certificate_number} ${r.customer_name} ${r.property_address}`.toLowerCase()
        if (!hay.includes(term)) return false
      }
      return true
    })
  }, [rows, filter, q])

  if (!rows) return <div className="flex min-h-full items-center justify-center"><Spinner light /></div>

  const TABS = [
    ['issued', 'Issued'],
    ['expiring', 'Expiring ≤ 12 mths'],
    ['void', 'Void'],
    ['all', 'All'],
  ]

  return (
    <div className="p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-brand-white">Guarantees</h1>
        <button
          onClick={() => generateGuaranteeTermsPdf().save('HUBB Guarantee Terms & Conditions v1.0.pdf')}
          className="rounded-lg border border-brand-yellow/50 px-3 py-2 text-xs font-bold text-brand-yellow hover:bg-brand-yellow/10"
        >
          📄 Guarantee T&amp;Cs
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {TABS.map(([k, label]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ${filter === k ? 'bg-brand-yellow text-brand-black' : 'border border-white/15 text-white/60'}`}
          >
            {label}
          </button>
        ))}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search cert / customer / address"
          className="ml-auto w-64 rounded-lg border border-white/15 bg-neutral-900 px-3 py-1.5 text-sm text-brand-white outline-none focus:border-brand-yellow"
        />
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-white/50">
            <tr className="border-b border-white/10">
              <th className="px-4 py-3">Certificate</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Property</th>
              <th className="px-4 py-3">Commences</th>
              <th className="px-4 py-3">Expires</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Certificate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5 text-white/80">
            {filtered.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-white/40">No guarantees.</td></tr>
            ) : filtered.map((r) => (
              <tr key={r.id} onClick={() => navigate(`/office/surveys/job/${r.job_id}`)} className="cursor-pointer hover:bg-white/5">
                <td className="px-4 py-3 font-semibold text-brand-white">{r.certificate_number}</td>
                <td className="px-4 py-3">{r.customer_name}</td>
                <td className="px-4 py-3 text-white/60">{r.property_address}</td>
                <td className="px-4 py-3">{fmt(r.commencement_date)}</td>
                <td className="px-4 py-3">{fmt(r.expiry_date)}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.status === 'issued' ? 'bg-status-approved/20 text-status-approved' : r.status === 'void' ? 'bg-status-declined/20 text-status-declined' : 'bg-white/10 text-white/60'}`}>
                    {r.status}{r.transferred_to ? ' · transferred' : ''}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    {r.pdf_path ? (
                      <>
                        <button
                          onClick={async (e) => { e.stopPropagation(); const u = await certUrl(r, false); if (u) window.open(u, '_blank') }}
                          className="rounded-lg border border-white/15 px-2.5 py-1 text-xs font-bold text-white/80 hover:bg-white/5"
                        >
                          View
                        </button>
                        <button
                          onClick={async (e) => { e.stopPropagation(); const u = await certUrl(r, true); if (u) window.open(u, '_blank') }}
                          className="rounded-lg border border-brand-yellow/50 px-2.5 py-1 text-xs font-bold text-brand-yellow hover:bg-brand-yellow/10"
                        >
                          Download
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-white/30">—</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
