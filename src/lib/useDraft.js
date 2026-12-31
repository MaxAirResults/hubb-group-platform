import { useEffect, useRef } from 'react'

// Keep a form's answers on the phone while it is being filled in, so a reload or a
// lost signal never costs the engineer their half-finished report. Photos are kept
// too (they are small JPEGs already), up to the browser's storage limit; if saving
// fails the form simply carries on in memory.
const KEY = (k) => `draft.v1.${k}`
export function readDraft(key) { try { return JSON.parse(localStorage.getItem(KEY(key)) || 'null') } catch { return null } }
export function clearDraft(key) { try { localStorage.removeItem(KEY(key)) } catch { /* ignore */ } }
export function useDraft(key, value, { enabled = true } = {}) {
  const t = useRef(null)
  useEffect(() => {
    if (!enabled) return
    clearTimeout(t.current)
    t.current = setTimeout(() => {
      try { localStorage.setItem(KEY(key), JSON.stringify({ at: Date.now(), value })) }
      catch { try { localStorage.setItem(KEY(key), JSON.stringify({ at: Date.now(), value: { ...value, photos: [] } })) } catch { /* full: give up quietly */ } }
    }, 400)
    return () => clearTimeout(t.current)
  }, [key, value, enabled])
}
// Drafts older than 3 days are stale: the day is long gone.
export function freshDraft(key, maxAgeMs = 3 * 86400e3) { const d = readDraft(key); return d && Date.now() - d.at < maxAgeMs ? d.value : null }
