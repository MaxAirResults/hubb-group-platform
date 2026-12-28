import { Link } from 'react-router-dom'

// A customer-facing document: white page, print-ready. The on-screen bar at
// the top is not part of the document.
export default function DocShell({ title, backTo, division, children, badge, pdf }) {
  return (
    <div className="min-h-full bg-neutral-200 text-black print:bg-white">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-black/10 bg-neutral-900 px-4 py-2.5 text-white print:hidden">
        <Link to={backTo} className="text-sm text-white/60 hover:text-white">← Back</Link>
        <span className="min-w-0 truncate text-sm font-semibold">{title}</span>
        <div className="flex items-center gap-2">
          {badge}
          {pdf && <button onClick={pdf} className="accent-bg rounded-lg px-3 py-1.5 text-xs font-semibold text-black hover:brightness-110">Download PDF</button>}
          <button onClick={() => window.print()} className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold hover:bg-white/10">Print</button>
        </div>
      </div>
      <div className="mx-auto my-6 max-w-[800px] bg-white px-10 py-10 shadow-xl print:my-0 print:max-w-none print:shadow-none">
        <header className="mb-8 flex items-start justify-between gap-6 border-b-2 pb-5" style={{ borderColor: division.accent }}>
          <div>
            <p className="text-2xl font-extrabold tracking-tight"><span style={{ color: '#f5c518' }}>HUBB</span> Group</p>
            <p className="text-[11px] font-semibold uppercase tracking-[0.25em]" style={{ color: division.accent }}>{division.name}</p>
          </div>
          <div className="text-right text-xs leading-relaxed text-black/60">
            <p className="font-semibold text-black">{division.legal_entity}</p>
            <p>{division.settings.company?.address}</p>
            <p>{division.settings.company?.phone} · {division.settings.company?.email}</p>
            <p>{division.settings.company?.website}</p>
          </div>
        </header>
        {children}
        <footer className="mt-10 border-t border-black/10 pt-4 text-[10px] leading-relaxed text-black/50">
          {division.legal_entity}
          {division.settings.company?.company_no && division.settings.company.company_no !== 'TBC' ? ` · Company no. ${division.settings.company.company_no}` : ''}
          {division.settings.company?.vat_no && division.settings.company.vat_no !== 'TBC' ? ` · VAT no. ${division.settings.company.vat_no}` : ''}
        </footer>
      </div>
    </div>
  )
}

export function Section({ title, children }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-black/50">{title}</h2>
      {children}
    </section>
  )
}

export function KV({ label, children }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-black/45">{label}</p>
      <p className="text-sm text-black/85">{children || '-'}</p>
    </div>
  )
}
