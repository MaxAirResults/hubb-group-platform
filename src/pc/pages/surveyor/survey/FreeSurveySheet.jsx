import { queueOp, isNetworkError } from '../../../lib/pricelist'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import Spinner from '../../../components/Spinner'
import SignaturePad from '../../../components/SignaturePad'
import { SurveyPhotos, SketchPad } from '../../../components/SurveyPhotos'
import Dictate from '../../../../components/Dictate'
import { CUSTOMER_TYPES, PROPERTY_TYPES, BUILT, WALLS, NOTICED, CHECKS, CAUSES, OUTCOMES, NEXT_STEPS, SEVERITY, labelsOf } from '../../../lib/surveySheet'

const BUCKET = 'survey-files'
const STAFF = ['admin', 'owner', 'manager']
const blankRow = () => ({ id: Math.random().toString(16).slice(2), name: '', notes: '', moisture_reading: '', severity: '', cause: '' })
const blankMeasure = () => ({ id: Math.random().toString(16).slice(2), where: '', length_m: '', height_m: '' })

// The free Survey Sheet, mirrored from the paper pad. The paper is what the
// customer sees and signs on the day; this is the record: ticks, readings,
// photos of the site and of the signed paperwork, a sketch, and the words the
// works team needs for the scope. Saves as you go.
export default function FreeSurveySheet() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user, role, profile } = useAuth()
  const isStaff = STAFF.includes(role)
  const backPath = isStaff ? `/office/surveys/job/${id}` : `/pc/surveyor/job/${id}`
  const [job, setJob] = useState(null)
  const [sd, setSd] = useState(null)
  const [sheet, setSheet] = useState({})
  const [rows, setRows] = useState([blankRow()])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState('')
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState('')
  const [more, setMore] = useState(false)
  const [scan, setScan] = useState(null)
  const timer = useRef(null)
  const say = (m) => { setToast(m); setTimeout(() => setToast(''), 3000) }

  useEffect(() => {
    (async () => {
      const { data: j, error } = await supabase.from('survey_jobs').select('*').eq('id', id).single()
      if (error) { setErr(error.message); setLoading(false); return }
      setJob(j)
      let { data: d } = await supabase.from('survey_data').select('*').eq('job_id', id).maybeSingle()
      if (!d) { const r = await supabase.from('survey_data').insert({ job_id: id, surveyor_id: j.assigned_surveyor_id || user?.id, started_at: new Date().toISOString() }).select().single(); d = r.data }
      setSd(d || {}); setSheet(d?.sheet || {})
      const rr = (d?.room_readings || []).map((r) => ({ id: Math.random().toString(16).slice(2), name: r.name || '', notes: r.notes || '', moisture_reading: r.moisture_reading ?? '', severity: r.severity || '', cause: r.cause || '' }))
      setRows(rr.length ? rr : [blankRow()])
      setLoading(false)
    })()
  }, [id, user?.id])

  // ── Saving ───────────────────────────────────────────────────────
  const saveJob = async (patch) => { setJob((j) => ({ ...j, ...patch })); const { error } = await supabase.from('survey_jobs').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id); if (error) say(error.message) }
  const flush = useCallback(async (nextSheet, nextRows, extra = {}) => {
    setSaving('saving')
    const readings = nextRows.filter((r) => r.name || r.notes).map(({ id: _i, ...r }) => ({ ...r, moisture_reading: r.moisture_reading === '' ? null : Number(r.moisture_reading) }))
    const patch = {
      sheet: nextSheet, room_readings: readings,
      primary_cause: labelsOf(CAUSES, nextSheet.main_causes).join(', ') || null,
      summary_findings: nextSheet.recommend || nextSheet.description || null,
      ...extra,
    }
    const { error } = await supabase.from('survey_data').update(patch).eq('job_id', id)
    if (error && isNetworkError(error)) { queueOp({ op: 'update', table: 'survey_data', col: 'job_id', val: id, row: patch }); setSaving('queued'); return }
    setSaving(error ? 'error' : 'saved'); if (error) say(error.message)
  }, [id])
  const queue = (nextSheet, nextRows, extra) => { clearTimeout(timer.current); timer.current = setTimeout(() => flush(nextSheet, nextRows, extra), 600) }
  const setS = (patch) => { const n = { ...sheet, ...patch }; setSheet(n); queue(n, rows) }
  const toggle = (key, v) => { const arr = sheet[key] || []; setS({ [key]: arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v] }) }
  const setRow = (rid, patch) => { const n = rows.map((r) => (r.id === rid ? { ...r, ...patch } : r)); setRows(n); queue(sheet, n) }
  const addRow = () => setRows([...rows, blankRow()])
  const dropRow = (rid) => { const n = rows.filter((r) => r.id !== rid); setRows(n.length ? n : [blankRow()]); queue(sheet, n) }
  const sign = (who, dataUrl) => { setSd((d) => ({ ...d, [who]: dataUrl })); queue(sheet, rows, { [who]: dataUrl || null }) }

  // The paper sheet, photographed, read into the digital sheet. The surveyor checks before it is applied.
  const readSheet = async () => {
    setBusy('scan')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/survey-scan', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ jobId: id }) })
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Could not read the sheet')
      setScan(j.read)
    } catch (e) { say(e.message) } finally { setBusy('') }
  }
  const applyScan = async () => {
    const r = scan; if (!r) return
    const jobPatch = {}
    for (const k of ['customer_type', 'property_type', 'property_age', 'wall_type']) if (r[k]) jobPatch[k] = r[k]
    if (Object.keys(jobPatch).length) await saveJob(jobPatch)
    const keep = (v) => v !== null && v !== undefined && v !== ''
    const nextSheet = { ...sheet }
    for (const k of ['noticed', 'checks', 'main_causes']) if (Array.isArray(r[k]) && r[k].length) nextSheet[k] = r[k]
    for (const k of ['noticed_duration', 'tried', 'humidity', 'temperature', 'recommend', 'outcome', 'next_step', 'price_given', 'follow_up_on', 'paper_order_no', 'description']) if (keep(r[k])) nextSheet[k] = r[k]
    if (Array.isArray(r.measurements) && r.measurements.length) nextSheet.measurements = r.measurements.map((m) => ({ id: Math.random().toString(16).slice(2), where: m.where || '', length_m: m.length_m ?? '', height_m: m.height_m ?? '' }))
    nextSheet.scanned_at = new Date().toISOString()
    const nextRows = Array.isArray(r.rooms) && r.rooms.length ? r.rooms.map((x) => ({ id: Math.random().toString(16).slice(2), name: x.name || '', notes: x.notes || '', moisture_reading: x.moisture_reading ?? '', severity: x.severity || '', cause: x.cause || '' })) : rows
    setSheet(nextSheet); setRows(nextRows); setScan(null)
    clearTimeout(timer.current); await flush(nextSheet, nextRows)
    say('Sheet read in. Check it over below.')
  }
  const measures = sheet.measurements || []
  const setMeasure = (mid, patch) => setS({ measurements: measures.map((m) => (m.id === mid ? { ...m, ...patch } : m)) })
  const addMeasure = () => setS({ measurements: [...measures, blankMeasure()] })
  const dropMeasure = (mid) => setS({ measurements: measures.filter((m) => m.id !== mid) })

  const finish = async () => {
    setBusy('finish')
    clearTimeout(timer.current); await flush(sheet, rows, { completed_at: new Date().toISOString() })
    const next = ['booked', 'in_progress'].includes(job.status) ? { status: 'survey_complete' } : {}
    await supabase.from('survey_jobs').update({ ...next, pipeline_stage: ['booked', null].includes(job.pipeline_stage) ? 'surveyed' : job.pipeline_stage, updated_at: new Date().toISOString() }).eq('id', id)
    await supabase.from('audit_log').insert({ job_id: id, user_id: user?.id, action: 'survey_sheet_completed', detail: 'Free survey sheet completed' })
    setBusy(''); say('Survey sheet saved')
    setJob((j) => ({ ...j, ...next }))
  }
  const pdf = async (email) => {
    setBusy(email ? 'email' : 'pdf')
    try {
      const doc = (await import('../../../lib/pdf/surveySheetPdf')).generateSurveySheetPdf({ job, sd: { ...sd, sheet, room_readings: rows }, surveyorName: profile?.full_name })
      const blob = doc.output('blob')
      const path = `${id}/documents/sheet-${job.job_number}.pdf`
      const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { upsert: true, contentType: 'application/pdf' })
      if (error) throw error
      if (!email) { window.open(URL.createObjectURL(blob), '_blank'); return }
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/pc/send-quote', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }, body: JSON.stringify({ action: 'email-doc', jobId: id, doc: 'sheet' }) })
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Could not send')
      say(`Survey sheet emailed to ${j.to}`)
    } catch (e) { say(e.message) } finally { setBusy('') }
  }

  if (loading) return <div className="flex min-h-full items-center justify-center bg-neutral-950"><Spinner light /></div>
  if (err || !job) return <div className="p-6 text-brand-white"><button onClick={() => navigate(backPath)} className="text-sm font-semibold text-brand-yellow">← Back</button><p className="mt-4 text-status-declined">{err || 'Not found'}</p></div>

  return (
    <div className="min-h-full bg-neutral-950 pb-32 text-brand-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-neutral-950/95 px-4 pb-3 backdrop-blur" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}>
        <div className="flex items-center justify-between">
          <button onClick={() => navigate(backPath)} className="py-1 text-sm font-semibold text-brand-yellow">← Back</button>
          <span className="text-[11px] text-white/40">{saving === 'saving' ? 'Saving…' : saving === 'saved' ? 'Saved' : saving === 'error' ? 'Not saved' : ''}</span>
        </div>
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-yellow">Survey sheet · {job.job_number}</p>
        <h1 className="text-lg font-extrabold leading-tight">{job.customer_name}</h1>
        <p className="text-xs text-white/50">{job.property_address}, {job.property_postcode}</p>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 pt-4">
        <Card title="1. Your paper sheet" hint="Fill the paper sheet with the customer as normal. Then photograph it here, flat and in good light, and the sketch too.">
          <SurveyPhotos jobId={id} room="Paperwork" label="Photos of the filled-in sheet" hint="Both sides if you used both. Block capitals read best." />
          <div className="mt-3"><SurveyPhotos jobId={id} room="Sketch" label="Photo of your sketch" hint="The sketch with measurements, on the dot-grid pad." /></div>
          <button onClick={readSheet} disabled={!!busy} className="mt-2 w-full rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-50">{busy === 'scan' ? 'Reading the sheet… (about 20 seconds)' : 'Read the sheet into the app'}</button>
          {sheet.scanned_at && !scan && <p className="text-xs text-white/40">Read in {new Date(sheet.scanned_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Read again if you change the paper.</p>}
          {scan && (
            <div className="rounded-xl border border-brand-yellow/40 bg-brand-yellow/10 p-3 text-sm">
              <p className="font-extrabold">Here is what we read. Look right?</p>
              <ul className="mt-2 space-y-1 text-white/80">
                {scan.description && <li><span className="text-white/50">What is going on: </span>{scan.description}</li>}
                {scan.main_causes?.length > 0 && <li><span className="text-white/50">Main cause: </span>{labelsOf(CAUSES, scan.main_causes).join(', ')}</li>}
                {scan.rooms?.length > 0 && <li><span className="text-white/50">Rooms: </span>{scan.rooms.map((r) => r.name).filter(Boolean).join(', ')}</li>}
                {scan.recommend && <li><span className="text-white/50">Recommend: </span>{scan.recommend}</li>}
                {scan.measurements?.length > 0 && <li><span className="text-white/50">Measurements: </span>{scan.measurements.map((m) => `${m.where} ${m.length_m ?? '?'}m${m.height_m ? ` × ${m.height_m}m` : ''}`).join('; ')}</li>}
                {scan.next_step && <li><span className="text-white/50">Next step: </span>{labelsOf(NEXT_STEPS, [scan.next_step]).join('') || scan.next_step}{scan.price_given ? ` · £${scan.price_given}` : ''}{scan.follow_up_on ? ` · follow up ${scan.follow_up_on}` : ''}</li>}
                {scan.unsure?.length > 0 && <li className="text-amber-200"><span className="text-white/50">Not sure about: </span>{scan.unsure.join('; ')}</li>}
              </ul>
              <div className="mt-3 flex gap-2">
                <button onClick={() => setScan(null)} className="flex-1 rounded-lg border border-white/20 py-2 text-xs font-semibold text-white">Not now</button>
                <button onClick={applyScan} className="flex-[2] rounded-lg bg-brand-yellow py-2 text-xs font-bold text-brand-black">Use this, I will fix anything wrong</button>
              </div>
            </div>
          )}
        </Card>
        <Card title="2. Photos of the property">
          <SurveyPhotos jobId={id} room="Site" label="Site photos" hint="Damp, mould, meter readings, the outside, the loft. The crew and the guarantee use these." />
        </Card>
        <Card title="3. What is going on" hint="Talk, do not type. What you found, what you told the customer, anything the office or Lewis should know.">
          <Dictate value={sheet.description || ''} onChange={(v) => setS({ description: v })} rows={5} placeholder="Tap the microphone and talk…" />
        </Card>
        <Card title="4. Measurements for the quote" hint="From your sketch. These are the numbers the quote lines use.">
          <div className="space-y-2">
            {measures.map((m) => (
              <div key={m.id} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2">
                <input value={m.where} onChange={(e) => setMeasure(m.id, { where: e.target.value })} placeholder="Wall or area" className={inp} />
                <input value={m.length_m} onChange={(e) => setMeasure(m.id, { length_m: e.target.value })} placeholder="m" type="number" inputMode="decimal" className={`${inp} w-20`} />
                <input value={m.height_m} onChange={(e) => setMeasure(m.id, { height_m: e.target.value })} placeholder="high" type="number" inputMode="decimal" className={`${inp} w-20`} />
                <button onClick={() => dropMeasure(m.id)} className="px-1 text-white/40">✕</button>
              </div>
            ))}
            <button onClick={addMeasure} className="w-full rounded-xl border border-dashed border-white/25 py-3 text-sm font-semibold text-white/70">+ Add a measurement</button>
          </div>
        </Card>
<Card title="5. Next step">
          <Chips options={NEXT_STEPS} value={sheet.next_step} onChange={(v) => setS({ next_step: v })} />
          {sheet.next_step === 'price_today' && <Txt label="Price given today (£ inc VAT)" value={sheet.price_given} onChange={(v) => setS({ price_given: v })} type="number" />}
          <div className="grid grid-cols-2 gap-3">
            <Txt label="Follow up on" value={sheet.follow_up_on} onChange={(v) => setS({ follow_up_on: v })} type="date" />
            <Txt label="Paper order form no." value={sheet.paper_order_no} onChange={(v) => setS({ paper_order_no: v })} />
          </div>
        </Card>
        <button onClick={() => setMore((m) => !m)} className="w-full rounded-xl border border-white/15 py-3 text-sm font-semibold text-white/70">{more ? 'Hide the detail' : 'More detail (optional, filled in from the sheet)'}</button>
        {more && <>
        <Card title="Customer and property">
          <Chips label="Customer is" options={CUSTOMER_TYPES} value={job.customer_type} onChange={(v) => saveJob({ customer_type: v })} />
          <Chips label="Property" options={PROPERTY_TYPES} value={job.property_type} onChange={(v) => saveJob({ property_type: v })} />
          <Chips label="Built" options={BUILT} value={job.property_age} onChange={(v) => saveJob({ property_age: v })} />
          <Chips label="Walls" options={WALLS} value={job.wall_type} onChange={(v) => saveJob({ wall_type: v })} />
        </Card>
        <Card title="What the customer has noticed">
          <Chips multi options={NOTICED} value={sheet.noticed || []} onToggle={(v) => toggle('noticed', v)} />
          <Txt label="How long has it been a problem?" value={sheet.noticed_duration} onChange={(v) => setS({ noticed_duration: v })} />
          <Txt label="Anything tried so far?" value={sheet.tried} onChange={(v) => setS({ tried: v })} />
        </Card>
        <Card title="Checks carried out">
          <Chips multi options={CHECKS} value={sheet.checks || []} onToggle={(v) => toggle('checks', v)} />
          <div className="grid grid-cols-2 gap-3">
            <Txt label="Room humidity %" value={sheet.humidity} onChange={(v) => setS({ humidity: v })} type="number" />
            <Txt label="Room temperature °C" value={sheet.temperature} onChange={(v) => setS({ temperature: v })} type="number" />
          </div>
        </Card>
        <Card title="Findings, room by room">
          <div className="space-y-3">
            {rows.map((r, i) => (
              <div key={r.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="mb-2 flex items-center justify-between"><span className="text-xs font-bold text-white/50">Room {i + 1}</span>{rows.length > 1 && <button onClick={() => dropRow(r.id)} className="text-xs text-status-declined">Remove</button>}</div>
                <input value={r.name} onChange={(e) => setRow(r.id, { name: e.target.value })} placeholder="Room or area" className={inp} />
                <textarea value={r.notes} onChange={(e) => setRow(r.id, { notes: e.target.value })} placeholder="What was found" rows={2} className={`${inp} mt-2`} />
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <input value={r.moisture_reading} onChange={(e) => setRow(r.id, { moisture_reading: e.target.value })} placeholder="Moisture %" type="number" inputMode="decimal" className={inp} />
                  <div className="flex gap-1">{SEVERITY.map(([k, l]) => <button key={k} onClick={() => setRow(r.id, { severity: k })} title={l} className={`flex-1 rounded-lg py-2 text-sm font-bold ${r.severity === k ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{k}</button>)}</div>
                </div>
                <input value={r.cause} onChange={(e) => setRow(r.id, { cause: e.target.value })} placeholder="Likely cause" className={`${inp} mt-2`} />
              </div>
            ))}
            <button onClick={addRow} className="w-full rounded-xl border border-dashed border-white/25 py-3 text-sm font-semibold text-white/70">+ Add a room</button>
          </div>
        </Card>
        <Card title="Main cause">
          <Chips multi options={CAUSES} value={sheet.main_causes || []} onToggle={(v) => toggle('main_causes', v)} />
        </Card>
        <Card title="What we recommend" hint="This is what the works team reads first. Say what, where and roughly how much.">
          <textarea value={sheet.recommend || ''} onChange={(e) => setS({ recommend: e.target.value })} rows={5} placeholder="e.g. Chemical DPC to rear kitchen wall (approx 4m), hack off and re-render 1.2m high, PIV unit in landing..." className={inp} />
          <Chips options={OUTCOMES} value={sheet.outcome} onChange={(v) => setS({ outcome: v })} />
        </Card>
        <Card title="Sketch in the app" hint="Only if you did not draw on paper.">
          <SketchPad jobId={id} onSaved={() => say('Sketch saved')} />
        </Card>
        <Card title="Signatures" hint="The paper copy carries the real signatures. Capture them here too if the customer is happy to.">
          <p className="mb-1 text-xs text-white/50">Surveyor</p><SignaturePad value={sd?.surveyor_signature || ''} onChange={(v) => sign('surveyor_signature', v)} />
          <p className="mb-1 mt-3 text-xs text-white/50">Customer</p><SignaturePad value={sd?.customer_signature || ''} onChange={(v) => sign('customer_signature', v)} />
          <p className="mt-2 text-[11px] leading-relaxed text-white/40">The customer's signature confirms that the surveyor visited and explained these findings. It is not an agreement to any works and not a formal written survey report.</p>
        </Card>
        </>}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-brand-black px-4 pt-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <div className="mx-auto grid max-w-md grid-cols-2 gap-2">
          <button onClick={() => pdf(false)} disabled={!!busy} className="rounded-xl border border-white/20 py-3 text-sm font-bold disabled:opacity-50">{busy === 'pdf' ? 'Working…' : 'Sheet PDF'}</button>
          <button onClick={() => pdf(true)} disabled={!!busy || !job.customer_email} className="rounded-xl border border-white/20 py-3 text-sm font-bold disabled:opacity-50">{busy === 'email' ? 'Sending…' : 'Email copy to customer'}</button>
          <button onClick={finish} disabled={!!busy} className="rounded-xl bg-white/10 py-3 text-sm font-bold disabled:opacity-50">{busy === 'finish' ? 'Saving…' : sd?.completed_at ? 'Save again' : 'Finish survey'}</button>
          <button onClick={() => navigate(`/pc/surveyor/job/${id}/quote-v2/new`)} className="rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black">Build the quote →</button>
        </div>
      </div>
      {toast && <div className="fixed inset-x-4 top-24 z-40 rounded-xl bg-white px-4 py-3 text-center text-sm font-semibold text-brand-black shadow-xl">{toast}</div>}
    </div>
  )
}

const inp = 'w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-base text-brand-white outline-none focus:border-brand-yellow'
const Card = ({ title, hint, children }) => (
  <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
    <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-yellow">{title}</h2>
    {hint && <p className="mt-0.5 text-xs text-white/45">{hint}</p>}
    <div className="mt-3 space-y-3">{children}</div>
  </section>
)
const Chips = ({ label, options, value, onChange, multi, onToggle }) => (
  <div>
    {label && <p className="mb-1.5 text-xs font-semibold text-white/50">{label}</p>}
    <div className="flex flex-wrap gap-2">
      {options.map(([k, l]) => {
        const on = multi ? (value || []).includes(k) : value === k
        return <button key={k} onClick={() => (multi ? onToggle(k) : onChange(on ? null : k))} className={`rounded-full px-3.5 py-2 text-sm font-semibold ${on ? 'bg-brand-yellow text-brand-black' : 'bg-white/10 text-white/70'}`}>{l}</button>
      })}
    </div>
  </div>
)
const Txt = ({ label, value, onChange, type = 'text' }) => (
  <label className="block"><span className="mb-1 block text-xs font-semibold text-white/50">{label}</span><input type={type} inputMode={type === 'number' ? 'decimal' : undefined} value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={inp} /></label>
)
