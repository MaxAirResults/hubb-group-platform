import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import Spinner from './Spinner'

const BUCKET = 'survey-files'
const MAX_DIM = 2000 // downscale cap on upload — plenty sharp, keeps files small

// Reject a promise if it hasn't settled in time — stops a wedged image decode
// or a stalled network call from hanging the whole upload forever.
function raceTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms)),
  ])
}

// Convert any picked image (incl. iPhone HEIC from the gallery) to an upright,
// downscaled JPEG so it displays for the office and embeds in the PDF report.
// Runs on the surveyor's phone (Safari decodes HEIC). Returns { blob, ext } or
// null if it couldn't be decoded (caller then uploads the original).
async function toJpegForUpload(file) {
  const render = (imgW, imgH, paint) => {
    const scale = Math.min(1, MAX_DIM / Math.max(imgW, imgH))
    const w = Math.max(1, Math.round(imgW * scale))
    const h = Math.max(1, Math.round(imgH * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    paint(ctx, w, h)
    return new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85))
  }
  // Preferred: createImageBitmap also applies EXIF orientation.
  try {
    let bmp
    try {
      bmp = await raceTimeout(
        createImageBitmap(file, { imageOrientation: 'from-image' }), 15000, 'decode'
      )
    } catch {
      bmp = await raceTimeout(createImageBitmap(file), 15000, 'decode')
    }
    const blob = await render(bmp.width, bmp.height, (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h))
    bmp.close?.()
    if (blob) return { blob, ext: 'jpg' }
  } catch {
    /* fall through */
  }
  // Fallback: <img> decode (Safari handles HEIC here too).
  try {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.src = url
    await raceTimeout(img.decode(), 15000, 'img decode')
    const blob = await render(img.naturalWidth, img.naturalHeight, (ctx, w, h) =>
      ctx.drawImage(img, 0, 0, w, h)
    )
    URL.revokeObjectURL(url)
    if (blob) return { blob, ext: 'jpg' }
  } catch {
    /* give up — caller uploads original */
  }
  return null
}

// Reusable photo capture for a given job + "room" tag (room name, 'External',
// or 'Front of Property'). Each photo has a description/caption. Rows live in
// survey_photos keyed by room_name.
export default function PhotoUploader({ jobId, roomName, max = 0, showCaption = true }) {
  const [photos, setPhotos] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)
  const cameraRef = useRef(null)

  const disabled = !roomName

  const load = useCallback(async () => {
    if (!roomName) { setPhotos([]); setLoading(false); return }
    const { data: rows, error } = await supabase
      .from('survey_photos')
      .select('*')
      .eq('job_id', jobId)
      .eq('room_name', roomName)
      .order('uploaded_at', { ascending: true })
    if (error) { setError(error.message); setLoading(false); return }
    const withUrls = await Promise.all(
      (rows ?? []).map(async (r) => {
        // Thumbnail transform — the uploader only shows small previews, so we
        // never pull the full-size original here (saves bandwidth).
        const { data } = await supabase.storage
          .from(BUCKET)
          .createSignedUrl(r.photo_url, 3600, { transform: { width: 400, quality: 55 } })
        return { ...r, url: data?.signedUrl }
      })
    )
    setPhotos(withUrls)
    setLoading(false)
  }, [jobId, roomName])

  useEffect(() => { load() }, [load])

  async function handleFiles(e) {
    const files = [...e.target.files]
    e.target.value = ''
    if (!files.length) return
    setUploading(true)
    setError('')
    let failed = 0
    for (const file of files) {
      if (max && photos.length >= max) break
      try {
        // Normalise to a downscaled JPEG (handles iPhone HEIC + rotation). Falls
        // back to the original only if it genuinely can't be decoded.
        const conv = await toJpegForUpload(file)
        const body = conv ? conv.blob : file
        const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9.-]/g, '_')
        const ext = conv ? conv.ext : (file.name.match(/\.[^.]+$/)?.[0]?.slice(1) || 'jpg')
        const path = `${jobId}/${Date.now()}-${baseName}.${ext}`
        const contentType = conv ? 'image/jpeg' : file.type || undefined
        // Retry the network upload — a single dropped packet on a weak signal
        // shouldn't lose the photo. 3 tries, each capped so it can't stall.
        let upErr = null
        for (let attempt = 1; attempt <= 3; attempt++) {
          const r = await raceTimeout(
            supabase.storage.from(BUCKET).upload(path, body, { contentType, upsert: true }),
            45000,
            'upload'
          ).catch((e) => ({ error: e }))
          upErr = r?.error || null
          if (!upErr) break
          await new Promise((res) => setTimeout(res, 1000 * attempt)) // backoff then retry
        }
        if (upErr) throw upErr
        const { data: inserted, error: insErr } = await supabase
          .from('survey_photos')
          .insert({ job_id: jobId, room_name: roomName, photo_url: path, caption: '' })
          .select('id')
          .single()
        if (insErr) throw insErr
        // If the phone's photo couldn't be converted on-device (Android can't
        // decode HEIC in the browser), the raw HEIC is now in storage — have the
        // server convert it to JPEG so it displays for the office + prints in the
        // report. No-op for photos already JPEG.
        if (!conv && inserted?.id) {
          try {
            const { data: { session } } = await supabase.auth.getSession()
            await raceTimeout(
              fetch('/api/pc/convert-photo', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${session?.access_token || ''}`,
                },
                body: JSON.stringify({ photoId: inserted.id }),
              }),
              60000,
              'server convert'
            )
          } catch (err) {
            console.error('Server conversion failed:', err?.message || err)
          }
        }
        await load() // show each photo the moment it lands (JPEG after conversion)
      } catch (err) {
        // One bad photo (e.g. dropped signal) shouldn't abandon the rest.
        failed++
        console.error('Photo upload failed:', err?.message || err)
      }
    }
    if (failed) {
      setError(
        `${failed} photo${failed > 1 ? 's' : ''} didn't upload — please tap add and try ${failed > 1 ? 'them' : 'it'} again.`
      )
    }
    setUploading(false)
  }

  function setCaption(id, caption) {
    setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, caption } : p)))
  }
  async function saveCaption(photo) {
    await supabase.from('survey_photos').update({ caption: photo.caption ?? '' }).eq('id', photo.id)
  }
  async function del(photo) {
    setPhotos((prev) => prev.filter((p) => p.id !== photo.id))
    await supabase.storage.from(BUCKET).remove([photo.photo_url])
    await supabase.from('survey_photos').delete().eq('id', photo.id)
  }

  const atMax = max > 0 && photos.length >= max

  return (
    <div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple={max !== 1}
        onChange={handleFiles}
        className="hidden"
      />
      {/* Direct camera capture — opens the rear camera in-app on a phone. */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFiles}
        className="hidden"
      />

      {loading ? (
        <div className="flex py-3"><Spinner light /></div>
      ) : (
        <div className="space-y-2">
          {photos.map((p) => (
            <div key={p.id} className="flex gap-3 rounded-xl border border-white/10 bg-white/5 p-2">
              {p.url ? (
                <img src={p.url} alt="" className="h-20 w-20 shrink-0 rounded-lg border border-white/15 object-cover" />
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-white/15"><Spinner light /></div>
              )}
              <div className="flex min-w-0 flex-1 flex-col justify-center">
                {showCaption && (
                  <input
                    value={p.caption ?? ''}
                    onChange={(e) => setCaption(p.id, e.target.value)}
                    onBlur={() => saveCaption(p)}
                    placeholder="Describe this photo…"
                    className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-brand-white placeholder-white/40 outline-none focus:border-brand-yellow"
                  />
                )}
                <button
                  type="button"
                  onClick={() => del(p)}
                  className={`self-start text-xs font-semibold text-status-declined ${showCaption ? 'mt-1' : ''}`}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}

          {!atMax && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                disabled={disabled || uploading}
                className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black active:brightness-95 disabled:opacity-40"
              >
                {uploading ? <Spinner /> : '📷 Take photo'}
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={disabled || uploading}
                className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand-yellow/50 py-3 text-sm font-bold text-brand-yellow active:bg-brand-yellow/10 disabled:opacity-40"
              >
                🖼️ Upload
              </button>
            </div>
          )}
        </div>
      )}

      {disabled && <p className="mt-1 text-xs text-white/40">Name the room first to add photos.</p>}
      {error && <p className="mt-1 text-xs text-status-declined">{error}</p>}
    </div>
  )
}
