import { useRef } from 'react'
import { CameraIcon, PhotoIcon } from './icons'

// Take or pick photos on the phone. Each is downscaled on-device to a small
// JPEG data URL so the prototype can keep it in localStorage; the real app
// uploads the same JPEG to the hubb-files bucket (see the live app's
// PhotoUploader for the HEIC/orientation handling that gets ported).
const MAX = 900

async function toSmallJpeg(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
    const scale = Math.min(1, MAX / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.7)
  } finally {
    URL.revokeObjectURL(url)
  }
}

const tile = 'flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/25 bg-white/5 text-white/40 active:bg-white/10'

// Two ways in: "Camera" opens the phone camera straight away; "Gallery"
// opens the photo library so engineers can add pictures they took earlier.
export default function PhotoPicker({ photos = [], onChange, step, max = 8 }) {
  const camera = useRef(null)
  const gallery = useRef(null)
  const mine = photos.filter((p) => p.step === step)

  async function pick(e) {
    const files = [...(e.target.files || [])].slice(0, max - mine.length)
    const added = []
    for (const f of files) {
      try { added.push({ id: crypto.randomUUID(), step, data: await toSmallJpeg(f), caption: '' }) } catch { /* skip undecodable */ }
    }
    onChange([...photos, ...added])
    e.target.value = ''
  }
  const remove = (id) => onChange(photos.filter((p) => p.id !== id))

  return (
    <div className="flex flex-wrap gap-2">
      {mine.map((p) => (
        <div key={p.id} className="relative h-20 w-20 overflow-hidden rounded-xl border border-white/10">
          <img src={p.data} alt="" className="h-full w-full object-cover" />
          <button type="button" onClick={() => remove(p.id)} aria-label="Remove photo"
            className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-[11px] text-white">✕</button>
        </div>
      ))}
      {mine.length < max && (
        <>
          <button type="button" onClick={() => camera.current?.click()} className={tile}>
            <CameraIcon width="20" height="20" /><span className="text-[10px]">Camera</span>
          </button>
          <button type="button" onClick={() => gallery.current?.click()} className={tile}>
            <PhotoIcon width="20" height="20" /><span className="text-[10px]">Gallery</span>
          </button>
        </>
      )}
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
      <input ref={gallery} type="file" accept="image/*" multiple className="hidden" onChange={pick} />
    </div>
  )
}
