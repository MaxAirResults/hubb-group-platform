import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// A phone keeps the app open for days. When a new release goes out, the copy
// on the phone would not know. This asks the server for the page every time
// the app comes back to the front or the person moves between pages (at most
// once a minute), and reloads when the script it points at has changed.
// Not while someone is in the middle of a form: only on a page change or on
// coming back to the app, never mid-page.
let last = 0, stale = false
async function current() {
  const r = await fetch('/index.html', { cache: 'no-store' })
  const html = await r.text()
  return (html.match(/\/assets\/index-[^"']+\.js/) || [])[0] || null
}
const mine = () => (Array.from(document.scripts).map((s) => s.src).find((src) => /\/assets\/index-[^/]+\.js$/.test(src)) || '').replace(/^https?:\/\/[^/]+/, '')

export default function ReleaseCheck() {
  const { pathname } = useLocation()
  useEffect(() => {
    if (import.meta.env.DEV) return
    // a new release found while on a page is applied on the next page change,
    // never under someone's feet while they are typing
    if (stale) { window.location.reload(); return }
    const check = async (reloadNow) => {
      if (Date.now() - last < 60000) return
      last = Date.now()
      try {
        const live = await current(), here = mine()
        if (live && here && live !== here) { if (reloadNow) window.location.reload(); else stale = true }
      } catch { /* offline - try again next time */ }
    }
    check(true)
    const onShow = () => { if (document.visibilityState === 'visible') check(false) }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [pathname])
  return null
}
