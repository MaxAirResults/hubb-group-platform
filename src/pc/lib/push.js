import { supabase } from './supabase'

// Web Push client helpers. The app is already an installable PWA; this adds
// opt-in push so alerts (and later the Brain's approval items) reach the phone.
const VAPID_PUBLIC = import.meta.env.VITE_VAPID_PUBLIC_KEY

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

export function pushSupported() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

// iOS only delivers web push when the app has been added to the Home Screen and
// opened from there (standalone). Detect that so we can guide the user.
export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
}
export function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null
  try { return await navigator.serviceWorker.register('/sw.js') } catch { return null }
}

export async function pushStatus() {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    return sub ? 'enabled' : 'off'
  } catch { return 'off' }
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('This device or browser does not support push notifications.')
  if (isIOS() && !isStandalone()) {
    throw new Error('On iPhone, first add this app to your Home Screen (Share → Add to Home Screen), open it from there, then enable notifications.')
  }
  if (!VAPID_PUBLIC) throw new Error('Push is not configured on the server yet.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Notifications were not allowed. Enable them for this app in your settings.')
  const reg = (await navigator.serviceWorker.ready) || (await registerSW())
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC),
  })
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/pc/push-subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
    body: JSON.stringify({ subscription: sub }),
  })
  if (!r.ok) throw new Error('Could not save your subscription. Try again.')
  return true
}

export async function sendTestPush() {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/pc/push-subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
    body: JSON.stringify({ test: true }),
  })
  if (!r.ok) throw new Error('Could not send a test notification.')
  return true
}
