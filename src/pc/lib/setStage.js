import { supabase } from './supabase'
import { stagePatch } from './pipeline'

// Move a job's pipeline stage via the server (so GHL's sales board stays in
// step), with an optimistic local patch for the caller to apply immediately.
// Returns { patch, ok, error? }. Callers roll back on !ok if they applied the
// optimistic patch.
export async function setJobStage(job, key, note) {
  const patch = stagePatch(job, key, note)
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const r = await fetch('/api/pc/set-stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
      body: JSON.stringify({ jobId: job.id, stage: key, note: note ?? undefined }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) return { patch, ok: false, error: j.error || 'Could not change stage' }
    return { patch, ok: true }
  } catch (e) {
    return { patch, ok: false, error: e.message }
  }
}
