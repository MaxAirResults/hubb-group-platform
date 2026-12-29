import { useEffect, useState } from 'react'
import { pushStatus, enablePush, sendTestPush, isIOS, isStandalone, pushSupported } from '../pc/lib/push'
import { Card, Button } from './ui'

// Turn on push notifications on this device. iPhones need the app on the Home Screen first.
export default function PushCard() {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { pushStatus().then(setSt).catch(() => setSt('off')) }, [])
  if (!pushSupported() || st === 'unsupported') return null
  const on = st === 'enabled'
  const denied = st === 'denied'
  return (
    <Card className="mb-3 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Notifications on this device</p>
      <p className="mt-1 text-sm text-white/70">{denied ? 'Blocked in your browser settings for this site. Allow notifications there, then come back.' : on ? 'On. You will hear about jobs, bookings and payments as they happen.' : isIOS() && !isStandalone() ? 'On an iPhone, first add the app to your Home Screen (Share, then Add to Home Screen), open it from there, then turn these on.' : 'Off. Turn them on to hear about new jobs, changes and payments without opening the app.'}</p>
      {msg && <p className="mt-2 text-xs text-white/50">{msg}</p>}
      <div className="mt-3 flex gap-2">
        {!on && !denied && !(isIOS() && !isStandalone()) && <Button disabled={busy} onClick={async () => { setBusy(true); try { await enablePush(); setSt(await pushStatus()); setMsg('Done') } catch (e) { setMsg(e.message) } finally { setBusy(false) } }}>Turn on</Button>}
        {on && <Button variant="ghost" disabled={busy} onClick={async () => { setBusy(true); try { await sendTestPush(); setMsg('Test sent') } catch (e) { setMsg(e.message) } finally { setBusy(false) } }}>Send a test</Button>}
      </div>
    </Card>
  )
}
