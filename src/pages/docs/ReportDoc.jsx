import { useParams, Link } from 'react-router-dom'
import { useStore } from '../../data/store'
import { jobById, divisionById, personById, reportFor, photosFor } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { fmtWhen } from '../../lib/dates'
import { REPORT_LABELS, OPTIONS, PHOTO_STEPS } from '../field/report/leakReportSchema'
import DocShell, { Section, KV } from './DocShell'
import { openPdf, reportPdfUrl } from '../../lib/api'

// The Leak Detection Report as the customer receives it - the same sections,
// numbering and photo placement as the current report.
export default function ReportDoc() {
  const { id } = useParams()
  const s = useStore()
  const { isField } = useDivision()
  const job = jobById(s, id)
  const report = reportFor(s, id)
  if (!job) return <div className="p-8 text-white">Job not found.</div>
  const division = divisionById(s, job.division_id)
  const engineer = personById(s, report?.by || job.assigned_to)
  const back = isField ? `/field/job/${id}` : `/office/job/${id}`
  if (!report) return <div className="flex min-h-full items-center justify-center bg-neutral-950 p-8 text-center text-white/60"><div>No report filed yet. <Link to={back} className="accent">Back</Link></div></div>

  // Photos numbered once, in section order, and reused in the media summary.
  const order = PHOTO_STEPS.filter((p) => !p.internal).map((p) => p.key)
  const photos = photosFor(s, id).filter((p) => order.includes(p.step)).sort((a, b) => order.indexOf(a.step) - order.indexOf(b.step))
    .map((p, i) => ({ ...p, n: i + 1 }))
  const by = (k) => photos.filter((p) => p.step === k)
  const L = REPORT_LABELS
  const tick = (v) => (v === 'yes' ? '✔ Yes' : v === 'no' ? '✘ No' : v === 'na' ? 'N/A' : '-')

  const badge = report.sent_at
    ? <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">Sent to customer</span>
    : <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-300">Held until paid</span>

  return (
    <DocShell title={`${division.settings.report_label} · ${job.job_number}`} backTo={back} division={division} badge={badge} pdf={() => openPdf(reportPdfUrl(job.id))}>
      {/* Cover */}
      <h1 className="text-2xl font-extrabold">Leak Detection Report</h1>
      <p className="mb-5 text-sm text-black/60">{job.address}, {job.postcode} · {fmtWhen(report.submitted_at)} · {engineer?.full_name}</p>
      <div className="mb-8 grid gap-4 sm:grid-cols-[1fr_1.2fr]">
        <div className="grid grid-cols-2 gap-3 self-start rounded-xl bg-neutral-100 p-4">
          <KV label="Site">{job.address}, {job.postcode}</KV>
          <KV label="Customer">{job.customer_name}</KV>
          <KV label="Date and time of inspection">{fmtWhen(report.submitted_at)}</KV>
          <KV label="Engineer in charge">{engineer?.full_name}</KV>
          <KV label="Reference">{job.job_number}</KV>
          <KV label="Property type">{L.property_type[report.property_type]}</KV>
        </div>
        {by('site')[0] ? <Photo p={by('site')[0]} tall /> : <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-neutral-100 text-xs text-black/40">No site photo</div>}
      </div>

      <h2 className="mb-4 border-b border-black/10 pb-2 text-base font-extrabold">1. Inspection / Property Assessment</h2>

      <Section title="1.1 General information">
        {report.work_title && <p className="mb-2 text-sm font-bold">{report.work_title}</p>}
        <Para text={report.work_description} />
        {report.damage_and_recommendations && <><p className="mb-1 mt-3 text-sm font-bold">Water damage and recommendations</p><Para text={report.damage_and_recommendations} /></>}
        {report.limitations && <><p className="mb-1 mt-3 text-sm font-bold">Limitations and further works</p><Para text={report.limitations} /></>}
        {(report.methods || []).length > 0 && <p className="mt-3 text-xs text-black/60">Detection methods: {report.methods.map((k) => L.methods[k]).join(', ')}</p>}
        <Grid photos={by('works')} />
      </Section>

      <Section title="1.2 Property assessment">
        <table className="w-full text-sm">
          <tbody>
            {OPTIONS.checklist.map((c) => (
              <tr key={c.key} className="border-b border-black/10"><td className="py-1.5 pr-4">{c.label}</td><td className="py-1.5 text-right font-semibold">{tick(report.checklist?.[c.key])}</td></tr>
            ))}
          </tbody>
        </table>
        <Grid photos={by('assessment')} />
      </Section>

      <Section title="1.3 Origin and causes of leak">
        {report.leak_found === 'yes' ? (
          <div className="grid grid-cols-2 gap-4 rounded-xl border-2 p-4 sm:grid-cols-3" style={{ borderColor: division.accent }}>
            <KV label="Location">{report.location}</KV>
            <KV label="System">{L.system[report.system]}</KV>
            <KV label="Cause of leak">{report.cause === 'other' ? `Other - ${report.cause_other}` : L.cause[report.cause]}</KV>
          </div>
        ) : (
          <div className="rounded-xl border-2 p-4" style={{ borderColor: division.accent }}>
            <p className="text-sm font-bold">No leak located on this visit</p>
            {report.location && <p className="mt-1 text-sm text-black/80">{report.location}</p>}
          </div>
        )}
        <Grid photos={by('origin')} />
      </Section>

      <Section title="1.4 Repairs & remediation">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <KV label="Repair works completed">{tick(report.repair_completed)}</KV>
          <KV label="Is any drying required?">{tick(report.drying_required)}</KV>
          <KV label="Estimated time to complete remedial works">{report.remedial_estimate}</KV>
        </div>
        {report.remedial_required && <><p className="mb-1 mt-3 text-[10px] font-semibold uppercase tracking-wider text-black/45">Remedial works required</p><Para text={report.remedial_required} /></>}
        <Grid photos={by('repairs')} />
      </Section>

      <Section title="1.5 Sign-off">
        <div className="flex flex-wrap items-end gap-10">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-black/45">On-site engineer</p>
            {report.engineer_signature ? <img src={report.engineer_signature} alt="Engineer signature" className="h-16" /> : <div className="h-16 w-40 border-b border-black/30" />}
            <p className="mt-1 text-sm font-semibold">{engineer?.full_name}</p>
            <p className="text-xs text-black/50">{fmtWhen(report.signed_at || report.submitted_at)}</p>
          </div>
        </div>
      </Section>

      {photos.length > 0 && (
        <>
          <h2 className="mb-4 mt-8 border-b border-black/10 pb-2 text-base font-extrabold">2. Media summary</h2>
          <div className="grid grid-cols-2 gap-3">
            {photos.map((p) => <Photo key={p.id} p={p} />)}
          </div>
        </>
      )}
    </DocShell>
  )
}

const Para = ({ text }) => text ? <p className="whitespace-pre-line text-sm leading-relaxed text-black/85">{text}</p> : <p className="text-sm text-black/40">-</p>
const Photo = ({ p, tall }) => (
  <figure>
    <img src={p.data} alt={p.caption || `Photo ${p.n}`} className={`w-full rounded-lg object-cover ${tall ? 'aspect-[4/3]' : 'aspect-[4/3]'}`} />
    <figcaption className="mt-1 text-[10px] text-black/50">Photo {p.n}{p.caption ? ` - ${p.caption}` : ''}</figcaption>
  </figure>
)
const Grid = ({ photos }) => photos.length ? <div className="mt-3 grid grid-cols-3 gap-2">{photos.map((p) => <Photo key={p.id} p={p} />)}</div> : null
