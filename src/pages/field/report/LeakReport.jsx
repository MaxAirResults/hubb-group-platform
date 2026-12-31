import { useState } from 'react'
import { useDraft, freshDraft, clearDraft } from '../../../lib/useDraft'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useStore, submitReport } from '../../../data/store'
import { jobById, divisionById, reportFor, openEntryFor, photosFor } from '../../../data/queries'
import { useAuth } from '../../../context/AuthContext'
import { Field, TextInput, OptionGrid, MultiOptionGrid, Select } from '../../../components/form'
import { Card, Button, Empty } from '../../../components/ui'
import SignaturePad from '../../../components/SignaturePad'
import PhotoPicker from '../../../components/PhotoPicker'
import Dictate from '../../../components/Dictate'
import { OPTIONS, EMPTY_REPORT, PHOTO_STEPS } from './leakReportSchema'

// The Leak Detection Report, filled in on site. Mirrors the current customer
// report section for section (see leakReportSchema.js). Submitting it files
// the report, raises the invoice from the sheet, and writes the engineer's
// pay item - their share of that invoice.

const STEPS = ['Arrival', 'General information', 'Property assessment', 'Origin & cause', 'Repairs & remediation', 'Sign-off']

export default function LeakReport() {
  const { id } = useParams()
  const s = useStore()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const job = jobById(s, id)
  const existing = reportFor(s, id)
  const draft = freshDraft(`leak-report.${id}`)
  const [step, setStep] = useState(draft?.step || 0)
  const clock = openEntryFor(s, id, profile.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [f, setF] = useState(() => draft?.f || ({
    ...EMPTY_REPORT,
    arrived_at: clock?.start || '',
    ...(existing || {}),
    photos: photosFor(s, id).filter((p) => p.step !== 'receipts'),
  }))
  useDraft(`leak-report.${id}`, { f, step })

  const division = divisionById(s, job?.division_id)

  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? v.target.value : v }))
  const setCheck = (k, v) => setF((x) => ({ ...x, checklist: { ...x.checklist, [k]: v } }))
  const photoCount = (k) => f.photos.filter((p) => p.step === k).length

  if (!job) return <div className="p-6"><Card><Empty>Job not found. <Link to="/field" className="accent">Back</Link></Empty></Card></div>

  const last = step === STEPS.length - 1
  const back = () => `/field/job/${job.id}`
  const submit = async () => {
    setBusy(true); setError('')
    try { await submitReport(job.id, { ...f, signed_at: new Date().toISOString() }, profile.id); clearDraft(`leak-report.${id}`); navigate(back()) }
    catch (e) { setError(e.message || 'Could not save the report. Check your signal and try again.') }
    finally { setBusy(false) }
  }

  // Every section has to be complete before the report can be submitted -
  // the invoice is raised from it, so nothing half-done goes out.
  const checks = [
    { ok: true, label: 'Arrival' },
    { ok: Boolean(f.work_description), label: 'Description of work' },
    { ok: OPTIONS.checklist.every((c) => f.checklist[c.key]), label: 'Property assessment - all four answered' },
    { ok: f.leak_found === 'no' || (f.leak_found === 'yes' && f.location && f.cause && (f.cause !== 'other' || f.cause_other)), label: 'Origin and cause' },
    { ok: Boolean(f.repair_completed && f.drying_required && (f.remedial_required || '').trim()), label: 'Repairs and remediation - including remedial works required' },
    { ok: Boolean(f.engineer_signature), label: 'Your signature' },
  ]
  const valid = checks[step].ok
  const complete = checks.every((c) => c.ok)

  const Photos = ({ step: k }) => {
    const meta = PHOTO_STEPS.find((p) => p.key === k)
    return (
      <Field label={`Photos - ${meta.label.toLowerCase()}${photoCount(k) ? ` (${photoCount(k)})` : ''}`} hint={meta.hint}>
        <PhotoPicker step={k} photos={f.photos} onChange={set('photos')} max={k === 'site' ? 2 : 20} />
      </Field>
    )
  }

  return (
    <div className="flex min-h-full flex-col bg-neutral-950">
      <header className="sticky top-0 z-10 border-b border-white/10 bg-black px-4 pb-3" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}>
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <button onClick={() => navigate(back())} className="text-sm text-white/50">✕ Close</button>
          <div className="min-w-0 text-center">
            <p className="truncate text-sm font-bold text-white">{division.settings.report_label}</p>
            <p className="truncate text-[11px] text-white/40">{job.address}, {job.postcode}</p>
          </div>
          <span className="text-xs tabular text-white/40">{step + 1}/{STEPS.length}</span>
        </div>
        <div className="flex gap-1">
          {STEPS.map((name, i) => (
            <button key={name} onClick={() => i <= step && setStep(i)} title={name} className={`h-1.5 flex-1 rounded-full transition ${i <= step ? 'accent-bg' : 'bg-white/10'}`} />
          ))}
        </div>
        <p className="accent mt-2 text-xs font-semibold">{step >= 1 && step <= 4 ? `1.${step} ` : step === 5 ? '1.5 ' : ''}{STEPS[step]}</p>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-5 pb-36">
        {step === 0 && <>
          <Photos step="site" />
          <Field label="Arrived on site at"><TextInput type="time" value={f.arrived_at} onChange={set('arrived_at')} /></Field>
          <Field label="Anyone home?">
            <OptionGrid cols={2} value={f.occupant_present} onChange={set('occupant_present')} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No - key access' }]} />
          </Field>
          <Field label="Property type"><OptionGrid cols={2} value={f.property_type} onChange={set('property_type')} options={OPTIONS.property_type} /></Field>
          <Card className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">What the office logged</p>
            <p className="mt-1.5 text-sm text-white/75">{job.reported || '-'}</p>
          </Card>
        </>}

        {step === 1 && <>
          <Field label="Report title" hint='e.g. "Trace and Access Report - Central Heating Pipework Leak"'>
            <TextInput value={f.work_title} onChange={set('work_title')} placeholder="Trace and Access Report - …" />
          </Field>
          <Field label="Description of work" hint="What you were called to, what you opened up, what you found and what you did. This is the report the customer reads.">
            <Dictate value={f.work_description} onChange={set('work_description')} rows={8}
              placeholder="On arrival at the property, trace and access works were undertaken at the client's request following reports of…" />
          </Field>
          <Field label="Water damage and recommendations" hint="What was damaged, what should happen next (drying, dehumidifiers, moisture checks before reinstatement).">
            <Dictate value={f.damage_and_recommendations} onChange={set('damage_and_recommendations')} rows={5} />
          </Field>
          <Field label="Limitations and further works" hint="What the inspection did and didn't cover.">
            <Dictate value={f.limitations} onChange={set('limitations')} rows={4}
              placeholder="The inspection and repair were limited to the identified area of damaged pipework…" />
          </Field>
          <Field label="Detection methods used">
            <MultiOptionGrid cols={2} value={f.methods} options={OPTIONS.methods} onChange={set('methods')} />
          </Field>
          <Photos step="works" />
        </>}

        {step === 2 && <>
          {OPTIONS.checklist.map((c) => (
            <Field key={c.key} label={c.label}>
              <OptionGrid cols={3} value={f.checklist[c.key] || ''} onChange={(v) => setCheck(c.key, v)} options={OPTIONS.yes_no_na} />
            </Field>
          ))}
          <Photos step="assessment" />
        </>}

        {step === 3 && <>
          <Field label="Was the leak located?"><OptionGrid cols={2} value={f.leak_found} onChange={set('leak_found')} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} /></Field>
          {f.leak_found === 'yes' && <>
            <Field label="Location" hint='Where exactly, e.g. "Landing hallway, under the floorboards by the airing cupboard".'>
              <TextInput value={f.location} onChange={set('location')} placeholder="Landing hallway" />
            </Field>
            <Field label="System"><OptionGrid cols={2} value={f.system} onChange={set('system')} options={OPTIONS.system} /></Field>
            <Field label="Cause of leak"><Select value={f.cause} onChange={set('cause')} placeholder="Choose" options={OPTIONS.cause} /></Field>
            {f.cause === 'other' && <Field label="Please specify"><TextInput value={f.cause_other} onChange={set('cause_other')} placeholder="Screw in pipe corroded" autoFocus /></Field>}
            <Photos step="origin" />
          </>}
          {f.leak_found === 'no' && (
            <Field label="What was ruled out" hint="So the customer knows what the visit covered.">
              <Dictate value={f.location} onChange={set('location')} rows={3} />
            </Field>
          )}
        </>}

        {step === 4 && <>
          <Field label="Repair works completed on this visit?">
            <OptionGrid cols={2} value={f.repair_completed} onChange={set('repair_completed')} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />
          </Field>
          {f.repair_completed === 'yes' && <Photos step="repairs" />}
          <Field label="Remedial works required" hint="Anything still to do - by us or others. Write 'None' if nothing.">
            <Dictate value={f.remedial_required} onChange={set('remedial_required')} rows={3} />
          </Field>
          <Field label="Is any drying required?"><OptionGrid cols={3} value={f.drying_required} onChange={set('drying_required')} options={OPTIONS.yes_no_na} /></Field>
          <Field label="Estimated time to complete remedial works">
            <TextInput value={f.remedial_estimate} onChange={set('remedial_estimate')} placeholder="e.g. 2 days once dry" />
          </Field>
        </>}

        {step === 5 && <>
          <Field label="Engineer sign-off" hint={`${profile.full_name} · signed on submit with the date and time.`}>
            <SignaturePad value={f.engineer_signature} onChange={set('engineer_signature')} />
          </Field>
          <Card className="p-4">
            <p className="mb-2 text-sm font-bold text-white">{complete ? 'Ready to submit' : 'Not finished yet'}</p>
            <ul className="space-y-1.5">
              {checks.map((c, i) => (
                <li key={c.label} className={`flex items-center gap-2 text-sm ${c.ok ? 'text-white/70' : 'text-amber-300'}`}>
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${c.ok ? 'accent-bg text-black' : 'border border-amber-300'}`}>{c.ok ? '✓' : ''}</span>
                  {c.ok ? c.label : <button type="button" className="underline" onClick={() => setStep(i)}>{c.label}</button>}
                </li>
              ))}
            </ul>
            {complete && <p className="mt-3 text-xs text-white/45">The report is filed and held for the customer. Next: the job sheet - hours, gas, materials - which raises the invoice.</p>}
          </Card>
          {error && <p className="mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{error}</p>}
        </>}
      </div>

      <div className="fixed inset-x-0 bottom-0 flex gap-3 border-t border-white/10 bg-black px-4 py-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <Button variant="ghost" className="flex-1" onClick={() => (step === 0 ? navigate(back()) : setStep(step - 1))}>{step === 0 ? 'Cancel' : 'Back'}</Button>
        <Button className="flex-[2]" disabled={busy || (last ? !complete : !valid)} onClick={() => (last ? submit() : setStep(step + 1))}>{busy ? 'Saving…' : last ? (existing ? 'Update report' : 'Submit report') : 'Next'}</Button>
      </div>
    </div>
  )
}

