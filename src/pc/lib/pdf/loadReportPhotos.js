import { supabase } from '../supabase'

const BUCKET = 'survey-files'
const MAX_DIM = 1400 // downscale cap — keeps the PDF small + sharp enough

// Browser-only: load a job's survey photos, correcting phone EXIF rotation and
// downscaling, ready to embed in the report PDF.
// Returns [{dataUrl,w,h,room_name,caption}].
export async function loadReportPhotos(jobId) {
  const { data: rows } = await supabase
    .from('survey_photos')
    .select('*')
    .eq('job_id', jobId)
    .order('uploaded_at', { ascending: true })

  const out = []
  for (const row of rows ?? []) {
    // Pull a right-sized version via image transform, not the full 3-5MB
    // original — a fraction of the bandwidth. normalize() still corrects EXIF
    // rotation and trims to MAX_DIM afterwards.
    const { data: signed } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(row.photo_url, 3600, { transform: { width: 1500, quality: 80 } })
    if (!signed?.signedUrl) continue
    try {
      const blob = await (await fetch(signed.signedUrl)).blob()
      const norm = await normalize(blob)
      out.push({ ...norm, room_name: row.room_name, caption: row.caption })
    } catch {
      /* skip unreadable image */
    }
  }
  return out
}

// Correct orientation (EXIF) + downscale, return a JPEG data URL and its
// upright dimensions.
async function normalize(blob) {
  let bitmap
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    bitmap = await createImageBitmap(blob)
  }
  const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.85), w, h }
}
