import { useRef, useState } from 'react'
import { useAuth } from '../../../context/AuthContext'
import { supabase } from '../../../lib/supabase'
import { Field } from '../../../components/form'
import SignaturePad from '../../../components/SignaturePad'

export default function Step7SignOff({ data, patch, onComplete, job }) {
  const { profile } = useAuth()
  const [confirming, setConfirming] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [copied, setCopied] = useState(false)
  const [videoUploading, setVideoUploading] = useState(false)
  const [videoError, setVideoError] = useState('')
  const videoRef = useRef(null)

  const hasSignature = Boolean(data.surveyor_signature)
  // Video is mandatory: either confirmed sent on WhatsApp, or uploaded in-app.
  const videoDone = Boolean(data.video_sent_at) || Boolean(data.video_path)
  const materials = data.materials ?? []
  const fullAddress = [job?.property_address, job?.property_postcode].filter(Boolean).join(', ')
  const today = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  function copyAddress() {
    navigator.clipboard?.writeText(fullAddress)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  function setMat(i, field, value) {
    patch({ materials: materials.map((m, idx) => (idx === i ? { ...m, [field]: value } : m)) })
  }
  function addMat() {
    patch({ materials: [...materials, { item: '', quantity: '', unit: '' }] })
  }
  function removeMat(i) {
    patch({ materials: materials.filter((_, idx) => idx !== i) })
  }

  async function confirmComplete() {
    setSubmitting(true)
    await onComplete()
    // navigation happens in onComplete
  }

  async function handleVideo(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setVideoUploading(true)
    setVideoError('')
    try {
      const ext = file.name.match(/\.[^.]+$/)?.[0]?.slice(1) || 'mp4'
      const path = `${job.id}/video-${Date.now()}.${ext}`
      const { error } = await supabase.storage
        .from('survey-files')
        .upload(path, file, { upsert: true, contentType: file.type || 'video/mp4' })
      if (error) throw error
      patch({ video_path: path })
    } catch (err) {
      setVideoError(err?.message || 'Video upload failed — try again, or send it on WhatsApp instead.')
    } finally {
      setVideoUploading(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Walkthrough video */}
      <div>
        <h2 className="mb-1 text-sm font-bold uppercase tracking-wider text-white/50">
          Walkthrough video <span className="text-status-declined">*required</span>
        </h2>
        <p className="text-sm text-white/60">
          A walkthrough video of the works required is required to finish. Send it on WhatsApp
          (quickest) using the address as the caption, then confirm below — or upload it here.
        </p>
        <div className="mt-3 rounded-xl border border-white/15 bg-white/5 p-3">
          <p className="text-sm text-white/80">{fullAddress || '—'}</p>
          <button
            type="button"
            onClick={copyAddress}
            className="mt-3 rounded-lg bg-brand-yellow px-3 py-1.5 text-xs font-bold text-brand-black"
          >
            {copied ? 'Copied ✓' : 'Copy address'}
          </button>
        </div>
        <button
          type="button"
          onClick={() => patch({ video_sent_at: data.video_sent_at ? null : new Date().toISOString() })}
          className={`mt-3 w-full rounded-xl py-3 text-sm font-bold ${
            data.video_sent_at
              ? 'border border-status-approved/50 text-status-approved'
              : 'bg-brand-yellow text-brand-black'
          }`}
        >
          {data.video_sent_at ? 'Sent on WhatsApp ✓ (tap to undo)' : "I've sent it on WhatsApp"}
        </button>

        <div className="my-2 text-center text-xs text-white/30">— or —</div>

        <input ref={videoRef} type="file" accept="video/*" onChange={handleVideo} className="hidden" />
        <button
          type="button"
          disabled={videoUploading}
          onClick={() => videoRef.current?.click()}
          className={`w-full rounded-xl border py-3 text-sm font-bold disabled:opacity-50 ${
            data.video_path
              ? 'border-status-approved/50 text-status-approved'
              : 'border-white/20 text-brand-white'
          }`}
        >
          {videoUploading ? 'Uploading video…' : data.video_path ? 'Video uploaded ✓ (tap to replace)' : '🎥 Upload video in-app'}
        </button>
        {videoError && <p className="mt-1 text-xs text-status-declined">{videoError}</p>}
      </div>

      {/* Estimated materials */}
      <div>
        <h2 className="mb-1 text-sm font-bold uppercase tracking-wider text-white/50">
          Estimated materials
        </h2>
        <p className="text-sm text-white/60">
          What will the works team need? This goes to the office so they can order.
        </p>
        <div className="mt-3 space-y-3">
          {materials.map((m, i) => (
            <div key={i} className="rounded-xl border border-white/15 bg-white/5 p-3">
              <input
                value={m.item ?? ''}
                onChange={(e) => setMat(i, 'item', e.target.value)}
                placeholder="Material (e.g. Damp-proof cream)"
                className="mb-2 w-full bg-transparent text-base font-semibold text-brand-white outline-none placeholder-white/30"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  value={m.quantity ?? ''}
                  onChange={(e) => setMat(i, 'quantity', e.target.value)}
                  placeholder="Qty"
                  className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-base text-brand-white outline-none focus:border-brand-yellow"
                />
                <input
                  value={m.unit ?? ''}
                  onChange={(e) => setMat(i, 'unit', e.target.value)}
                  placeholder="Unit"
                  className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-base text-brand-white outline-none focus:border-brand-yellow"
                />
                <button
                  type="button"
                  onClick={() => removeMat(i)}
                  className="rounded-lg border border-status-declined/40 text-sm font-semibold text-status-declined"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={addMat}
          className="mt-3 w-full rounded-xl border-2 border-dashed border-brand-yellow/50 py-2.5 text-sm font-bold text-brand-yellow active:bg-brand-yellow/10"
        >
          + Add material
        </button>
      </div>

      {/* Signature */}
      <Field label="Surveyor signature" hint="Sign in the box below.">
        <SignaturePad
          value={data.surveyor_signature}
          onChange={(sig) => patch({ surveyor_signature: sig })}
        />
      </Field>

      <div className="grid grid-cols-2 gap-4 rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
        <div>
          <p className="text-white/40">Surveyor</p>
          <p className="font-semibold text-brand-white">{profile?.full_name}</p>
        </div>
        <div>
          <p className="text-white/40">Date</p>
          <p className="font-semibold text-brand-white">{today}</p>
        </div>
      </div>

      <button
        type="button"
        disabled={!hasSignature || !videoDone}
        onClick={() => setConfirming(true)}
        className="w-full rounded-xl bg-brand-yellow py-4 text-base font-bold text-brand-black active:brightness-95 disabled:opacity-40"
      >
        Mark Survey Complete
      </button>
      {(!hasSignature || !videoDone) && (
        <p className="mt-2 text-center text-xs text-white/40">
          {!videoDone && !hasSignature
            ? 'Handle the walkthrough video and add your signature to complete.'
            : !videoDone
              ? 'Send/upload the walkthrough video to complete the survey.'
              : 'Add your signature to complete the survey.'}
        </p>
      )}

      {confirming && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-xl border border-white/15 bg-neutral-900 p-6">
            <h2 className="text-lg font-bold text-brand-white">Complete this survey?</h2>
            <p className="mt-2 text-sm text-white/60">
              This sends the survey to the office to price up the quote. You won't be able to
              edit the survey after this.
            </p>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirming(false)}
                className="flex-1 rounded-xl border border-white/20 py-3 text-base font-semibold text-brand-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={confirmComplete}
                className="flex-1 rounded-xl bg-brand-yellow py-3 text-base font-bold text-brand-black disabled:opacity-60"
              >
                {submitting ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
