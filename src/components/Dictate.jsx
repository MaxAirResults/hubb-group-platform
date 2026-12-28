import { useEffect, useRef, useState } from 'react'
import { inputCls } from './form'

// A textarea with a microphone. Uses the browser's speech recognition where
// it exists (Safari on iPhone, Chrome) so an engineer can talk the narrative
// in rather than type it standing in a hallway. Later: an AI draft from the
// structured answers that the engineer edits (HUBB Brain).
const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

export default function Dictate({ value, onChange, rows = 5, placeholder }) {
  const [on, setOn] = useState(false)
  const rec = useRef(null)
  const base = useRef('')

  useEffect(() => () => rec.current?.stop(), [])

  function toggle() {
    if (on) { rec.current?.stop(); setOn(false); return }
    if (!SR) return
    const r = new SR()
    r.lang = 'en-GB'; r.continuous = true; r.interimResults = true
    base.current = value ? value.replace(/\s+$/, '') + ' ' : ''
    r.onresult = (e) => {
      let text = ''
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript
      onChange(base.current + text)
    }
    r.onend = () => setOn(false)
    r.onerror = () => setOn(false)
    rec.current = r
    r.start()
    setOn(true)
  }

  return (
    <div className="relative">
      <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${inputCls} pr-12`} />
      {SR && (
        <button type="button" onClick={toggle} aria-label={on ? 'Stop dictating' : 'Dictate'}
          className={`absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full text-lg transition ${on ? 'bg-red-500 text-white animate-pulse' : 'bg-white/10 text-white/60 hover:bg-white/20'}`}>
          ●
        </button>
      )}
      {on && <p className="mt-1 text-xs text-red-300">Listening - tap to stop.</p>}
    </div>
  )
}
