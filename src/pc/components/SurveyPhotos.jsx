import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import Spinner from './Spinner'

const BUCKET = 'survey-files'

async function shrink(file, max = 1600) {
  const bmp = await createImageBitmap(file).catch(() => null)
  if (!bmp) return file
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.82))
}

// Photos against a job under one heading ("Site", "Paperwork", "Sketch"...).
// Same table and bucket paths as the paid survey, so the office sees them in one place.
export function SurveyPhotos({ jobId, room, label, hint, accept = 'image/*', capture = 'environment' }) {
  const [photos, setPhotos] = useState([])
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const { data } = await supabase.from('survey_photos').select('*').eq('job_id', jobId).eq('room_name', room).order('uploaded_at')
    const rows = data || []
    const urls = await Promise.all(rows.map((p) => supabase.storage.from(BUCKET).createSignedUrl(p.photo_url, 3600).then((r) => r.data?.signedUrl)))
    setPhotos(rows.map((p, i) => ({ ...p, url: urls[i] })))
  }, [jobId, room])
  useEffect(() => { load() }, [load])
  const add = async (e) => {
    const files = [...(e.target.files || [])]; e.target.value = ''
    if (!files.length) return
    setBusy(true)
    for (const f of files) {
      const blob = await shrink(f)
      const path = `${jobId}/${Date.now()}-${room.toLowerCase().replace(/\s+/g, '-')}.jpg`
      const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
      if (!error) await supabase.from('survey_photos').insert({ job_id: jobId, room_name: room, photo_url: path, caption: '' })
    }
    await load(); setBusy(false)
  }
  const remove = async (p) => { await supabase.from('survey_photos').delete().eq('id', p.id); await supabase.storage.from(BUCKET).remove([p.photo_url]); load() }
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-white/50">{label || room}</p>
      {hint && <p className="mb-2 text-xs text-white/40">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {photos.map((p) => (
          <div key={p.id} className="relative h-24 w-24 overflow-hidden rounded-lg bg-white/10">
            {p.url && <a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="" className="h-full w-full object-cover" /></a>}
            <button onClick={() => remove(p)} className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 text-xs font-bold text-white">✕</button>
          </div>
        ))}
        <label className="flex h-24 w-24 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-white/30 text-white/60 active:bg-white/10">
          {busy ? <Spinner light /> : <><span className="text-2xl">+</span><span className="text-[10px]">Photo</span></>}
          <input type="file" accept={accept} capture={capture} multiple className="hidden" onChange={add} disabled={busy} />
        </label>
      </div>
    </div>
  )
}

// A finger sketch of the room or wall, saved as a photo under "Sketch".
// Same drawing approach as the signature pad (pointer events, preventDefault,
// backing store sized from the laid-out element), plus a resize observer so a
// canvas that mounts before layout still gets a real size.
export function SketchPad({ jobId, onSaved }) {
  const ref = useRef(null)
  const drawing = useRef(false)
  const last = useRef({ x: 0, y: 0 })
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const c = ref.current
    const size = () => {
      const w = c.offsetWidth, h = c.offsetHeight
      if (!w || !h || (c.width === w && c.height === h)) return
      const keep = c.width && c.height ? c.toDataURL() : null
      c.width = w; c.height = h
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h)
      ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111'
      if (keep) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, w, h); img.src = keep }
    }
    size()
    const ro = new ResizeObserver(size); ro.observe(c)
    return () => ro.disconnect()
  }, [])
  const pos = (e) => { const r = ref.current.getBoundingClientRect(); return { x: (e.clientX - r.left) * (ref.current.width / r.width), y: (e.clientY - r.top) * (ref.current.height / r.height) } }
  const down = (e) => { e.preventDefault(); drawing.current = true; last.current = pos(e); try { ref.current.setPointerCapture(e.pointerId) } catch { /* older browsers */ } }
  const move = (e) => {
    if (!drawing.current) return
    e.preventDefault()
    const ctx = ref.current.getContext('2d'); const p = pos(e)
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111'
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke()
    last.current = p; setDirty(true)
  }
  const up = () => { drawing.current = false }
  const clear = () => { const c = ref.current; const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); setDirty(false) }
  const save = async () => {
    setBusy(true)
    const blob = await new Promise((res) => ref.current.toBlob(res, 'image/png'))
    const path = `${jobId}/${Date.now()}-sketch.png`
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/png' })
    if (!error) { await supabase.from('survey_photos').insert({ job_id: jobId, room_name: 'Sketch', photo_url: path, caption: '' }); clear(); onSaved?.() }
    setBusy(false)
  }
  return (
    <div>
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
        style={{ touchAction: 'none', WebkitUserSelect: 'none', userSelect: 'none' }} className="h-64 w-full rounded-xl border border-white/20 bg-white" />
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={clear} className="rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-white/70">Clear</button>
        <button type="button" onClick={save} disabled={!dirty || busy} className="rounded-lg bg-brand-yellow px-4 py-2 text-xs font-bold text-brand-black disabled:opacity-40">{busy ? 'Saving…' : 'Save sketch'}</button>
      </div>
    </div>
  )
}
