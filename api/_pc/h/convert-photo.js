import convert from 'heic-convert'
import { admin, requireUser } from '../lib/supabaseAdmin.js'

const BUCKET = 'survey-files'

// Ensures a just-uploaded survey photo is a JPEG. Phones that save HEIC (many
// Android + iPhone defaults) can't be converted in the browser on Android, so
// the raw HEIC lands in storage and won't display for the office or embed in
// the PDF. The client calls this right after uploading; we convert server-side
// (works regardless of device) and swap the file in place. Idempotent + a no-op
// for files that are already JPEG/PNG.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  let user, profile
  try {
    ;({ user, profile } = await requireUser(req.headers.authorization))
  } catch (e) {
    return res.status(e.status || 401).json({ error: e.message })
  }

  const photoId = req.body?.photoId
  if (!photoId) return res.status(400).json({ error: 'photoId required' })

  const sb = admin()
  try {
    // Look up the photo + its job, and confirm this user may touch it.
    const { data: photo } = await sb
      .from('survey_photos').select('id, job_id, photo_url').eq('id', photoId).maybeSingle()
    if (!photo) return res.status(404).json({ error: 'Photo not found' })

    const { data: job } = await sb
      .from('survey_jobs').select('assigned_surveyor_id').eq('id', photo.job_id).maybeSingle()
    const isStaff = ['admin', 'owner', 'manager'].includes(profile?.role)
    const isOwner = job && job.assigned_surveyor_id === user.id
    if (!isStaff && !isOwner) return res.status(403).json({ error: 'Not authorised' })

    // Download and inspect the current file.
    const { data: blob, error: dErr } = await sb.storage.from(BUCKET).download(photo.photo_url)
    if (dErr) return res.status(404).json({ error: 'File missing' })
    const buf = Buffer.from(await blob.arrayBuffer())

    // Already a web-safe format → nothing to do.
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8
    const isPng = buf[0] === 0x89 && buf[1] === 0x50
    if (isJpeg || isPng) return res.status(200).json({ ok: true, converted: false })

    // Convert (heic-convert handles HEIC/HEIF). If it can't decode, leave as-is.
    let outBuf
    try {
      outBuf = await convert({ buffer: buf, format: 'JPEG', quality: 0.82 })
    } catch (e) {
      return res.status(422).json({ error: 'Could not convert image', detail: e.message })
    }

    const newPath = photo.photo_url.replace(/\.[^.]+$/, '') + '.jpg'
    const { error: upErr } = await sb.storage
      .from(BUCKET).upload(newPath, outBuf, { contentType: 'image/jpeg', upsert: true })
    if (upErr) throw upErr
    await sb.from('survey_photos').update({ photo_url: newPath }).eq('id', photo.id)
    if (newPath !== photo.photo_url) await sb.storage.from(BUCKET).remove([photo.photo_url])

    return res.status(200).json({ ok: true, converted: true, photo_url: newPath })
  } catch (e) {
    return res.status(500).json({ error: e.message })
  }
}
