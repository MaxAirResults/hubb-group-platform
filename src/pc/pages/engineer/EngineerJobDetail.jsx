import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useNavigate, useOutletContext } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import Spinner from '../../components/Spinner'

const BUCKET = 'survey-files'

export default function EngineerJobDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { reload } = useOutletContext()
  const [job, setJob] = useState(null)
  const [lines, setLines] = useState([])
  const [updates, setUpdates] = useState([])
  const [loading, setLoading] = useState(true)

  // new-update form
  const [note, setNote] = useState('')
  const [pct, setPct] = useState(0)
  const [files, setFiles] = useState([]) // {path, url}
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const camRef = useRef(null)

  const load = useCallback(async () => {
    const [{ data: j }, { data: qs }, { data: ups }] = await Promise.all([
      supabase.from('survey_jobs').select('*').eq('id', id).maybeSingle(),
      supabase.from('quotes').select('id, customer_response, created_at').eq('job_id', id).order('created_at', { ascending: false }),
      supabase.from('works_updates').select('*').eq('job_id', id).order('created_at', { ascending: false }),
    ])
    setJob(j)
    setUpdates(ups || [])
    const quote = (qs || []).find((q) => q.customer_response === 'accepted') || (qs || [])[0]
    if (quote) {
      const { data: ls } = await supabase.from('quote_lines').select('description, specification, quantity, unit').eq('quote_id', quote.id)
      setLines(ls || [])
    }
    setPct(j?.works_status === 'complete' ? 100 : 0)
    setLoading(false)
  }, [id])
  useEffect(() => { load() }, [load])

  async function addPhotos(e) {
    const picked = Array.from(e.target.files || [])
    if (!picked.length) return
    setUploading(true); setError('')
    try {
      for (const f of picked) {
        const ext = (f.name.split('.').pop() || 'jpg').toLowerCase()
        const path = `${id}/works/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
        const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, f, { upsert: false })
        if (upErr) throw upErr
        const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600)
        setFiles((prev) => [...prev, { path, url: signed?.signedUrl }])
      }
    } catch (err) { setError(err.message) } finally { setUploading(false); if (camRef.current) camRef.current.value = '' }
  }

  async function postUpdate(isCompletion) {
    if (!note.trim() && !files.length && !isCompletion) return setError('Add a note or a photo.')
    setSaving(true); setError('')
    try {
      const { error: insErr } = await supabase.from('works_updates').insert({
        job_id: id, engineer_id: user.id, note: note.trim() || null,
        percent_complete: isCompletion ? 100 : (pct || null),
        photos: files.map((f) => f.path), is_completion: !!isCompletion,
      })
      if (insErr) throw insErr
      await supabase.from('survey_jobs').update({ works_status: isCompletion ? 'complete' : 'in_progress', updated_at: new Date().toISOString() }).eq('id', id)
      setNote(''); setFiles([])
      await load(); reload?.()
    } catch (err) { setError(err.message) } finally { setSaving(false) }
  }

  if (loading) return <div className="flex min-h-full items-center justify-center"><Spinner light /></div>
  if (!job) return <div className="p-8 text-white/60">Job not found.</div>

  const inputCls = 'w-full rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 text-sm text-brand-white outline-none focus:border-brand-yellow'

  return (
    <div className="mx-auto max-w-md px-5 pt-6">
      <button onClick={() => navigate('/pc/engineer/jobs')} className="mb-3 text-sm font-semibold text-white/50">← My Jobs</button>
      <h1 className="text-xl font-extrabold text-brand-white">{job.customer_name}</h1>
      <p className="text-sm text-white/50">{job.property_address} {job.property_postcode}</p>
      <p className="mt-1 text-xs text-brand-yellow">{job.works_start_date ? new Date(job.works_start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'TBC'} · {job.works_days || 1} day{(job.works_days || 1) === 1 ? '' : 's'} · {job.works_status === 'complete' ? 'Complete ✓' : job.works_status === 'in_progress' ? 'In progress' : 'Scheduled'}</p>

      {/* Scope */}
      <h2 className="mt-5 text-sm font-bold uppercase tracking-wide text-white/40">Works to carry out</h2>
      <div className="mt-2 space-y-2">
        {lines.length ? lines.map((l, i) => (
          <div key={i} className="rounded-lg border border-white/10 bg-neutral-900 p-3">
            <p className="text-sm font-semibold text-brand-white">{l.description}</p>
            {l.specification && <p className="mt-0.5 text-xs text-white/60">{l.specification}</p>}
            {l.quantity ? <p className="mt-0.5 text-[11px] text-white/40">{l.quantity} {l.unit || ''}</p> : null}
          </div>
        )) : <p className="text-sm text-white/40">No quote scope on file.</p>}
      </div>

      {/* Add update */}
      {job.works_status !== 'complete' && (
        <div className="mt-6 rounded-xl border border-white/10 bg-neutral-900 p-4">
          <h2 className="text-sm font-bold text-brand-white">Log an update</h2>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What have you done today? Any issues?" className={`mt-2 ${inputCls}`} />
          <label className="mt-3 block text-xs text-white/50">Progress: {pct}%
            <input type="range" min="0" max="100" step="5" value={pct} onChange={(e) => setPct(Number(e.target.value))} className="mt-1 w-full accent-brand-yellow" />
          </label>
          {files.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">{files.map((f, i) => <img key={i} src={f.url} alt="" className="h-16 w-16 rounded object-cover" />)}</div>
          )}
          <input ref={camRef} type="file" accept="image/*" capture="environment" multiple onChange={addPhotos} className="hidden" />
          <div className="mt-3 flex gap-2">
            <button onClick={() => camRef.current?.click()} disabled={uploading} className="flex-1 rounded-lg border border-white/20 py-2 text-sm font-semibold text-brand-white disabled:opacity-50">{uploading ? 'Uploading…' : '📷 Add photos'}</button>
            <button onClick={() => postUpdate(false)} disabled={saving} className="flex-1 rounded-lg bg-brand-yellow py-2 text-sm font-bold text-brand-black disabled:opacity-60">{saving ? 'Saving…' : 'Post update'}</button>
          </div>
          {error && <p className="mt-2 text-sm text-status-declined">{error}</p>}
          <button onClick={() => { if (window.confirm('Mark the works complete and file the completion report?')) postUpdate(true) }} disabled={saving} className="mt-3 w-full rounded-lg border border-status-approved/40 py-2 text-sm font-bold text-status-approved disabled:opacity-50">✓ Finish job (completion report)</button>
        </div>
      )}

      {/* Daily log */}
      <h2 className="mt-6 text-sm font-bold uppercase tracking-wide text-white/40">Log</h2>
      <div className="mt-2 space-y-3 pb-4">
        {updates.length ? updates.map((u) => <LogItem key={u.id} u={u} />) : <p className="text-sm text-white/40">No updates yet.</p>}
      </div>
    </div>
  )
}

function LogItem({ u }) {
  const [urls, setUrls] = useState([])
  useEffect(() => {
    const paths = Array.isArray(u.photos) ? u.photos : []
    if (!paths.length) return
    Promise.all(paths.map((p) => supabase.storage.from(BUCKET).createSignedUrl(p, 3600).then((r) => r.data?.signedUrl).catch(() => null))).then((r) => setUrls(r.filter(Boolean)))
  }, [u.photos])
  return (
    <div className={`rounded-lg border p-3 ${u.is_completion ? 'border-status-approved/40 bg-status-approved/5' : 'border-white/10 bg-neutral-900'}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white/50">{new Date(u.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        {u.is_completion ? <span className="text-xs font-bold text-status-approved">COMPLETION</span> : u.percent_complete != null ? <span className="text-xs text-brand-yellow">{u.percent_complete}%</span> : null}
      </div>
      {u.note && <p className="mt-1 text-sm text-brand-white">{u.note}</p>}
      {urls.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{urls.map((url, i) => <img key={i} src={url} alt="" className="h-20 w-20 rounded object-cover" />)}</div>}
    </div>
  )
}
