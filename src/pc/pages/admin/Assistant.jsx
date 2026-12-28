import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'

// Chat with the assistant in the browser. Same brain and memory as WhatsApp.
// Anything outbound or money-related is held until Max confirms (the yellow bar).
async function authHeaders() {
  const { data: { session } } = await supabase.auth.getSession()
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` }
}

const SUGGESTIONS = ["What's pending?", 'Who owes us money?', 'Status of the Smith job', 'Book a survey for a new customer']

export default function Assistant() {
  const [turns, setTurns] = useState([])
  const [pending, setPending] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bottom = useRef(null)

  async function load() {
    try {
      const r = await fetch('/api/pc/agent-chat', { headers: await authHeaders() })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not load')
      setTurns(j.turns || [])
      setPending(j.pending || null)
    } catch (e) { setError(e.message) }
  }
  useEffect(() => { load() }, [])
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [turns, busy])

  async function send(msg) {
    const t = (msg ?? text).trim()
    if (!t || busy) return
    setText('')
    setError('')
    setBusy(true)
    setTurns((prev) => [...prev, { role: 'user', text: t }])
    try {
      const r = await fetch('/api/pc/agent-chat', { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ text: t }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'The assistant did not reply')
      setTurns((prev) => [...prev, { role: 'assistant', text: j.reply }])
      setPending(j.pending || null)
    } catch (e) {
      setError(e.message)
    } finally { setBusy(false) }
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col p-6 lg:p-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-brand-white">Assistant</h1>
          <p className="text-sm text-white/50">Same assistant as WhatsApp, same memory. Anything that goes to a customer or touches money waits for your yes.</p>
        </div>
        <button onClick={load} className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white/70">Refresh</button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-white/5 p-4">
        {turns.length === 0 && !busy && (
          <div className="p-6 text-center text-sm text-white/40">
            Nothing yet. Try one of these:
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70 hover:border-brand-yellow">{s}</button>)}
            </div>
          </div>
        )}
        {turns.map((t, i) => t.role === 'tool' ? (
          <div key={i} className="text-center text-[11px] uppercase tracking-wider text-white/30">looked up: {t.text}</div>
        ) : (
          <div key={i} className={`flex ${t.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${t.role === 'user' ? 'bg-brand-yellow text-brand-black' : 'bg-neutral-900 text-brand-white'}`}>{t.text}</div>
          </div>
        ))}
        {busy && <div className="text-sm text-white/40">Thinking…</div>}
        <div ref={bottom} />
      </div>

      {pending && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-yellow/40 bg-brand-yellow/10 px-4 py-3">
          <div className="text-sm text-brand-white"><span className="font-bold text-brand-yellow">Waiting for your yes:</span> {pending.summary}</div>
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => send('yes')} className="rounded-xl bg-brand-yellow px-4 py-2 text-sm font-bold text-brand-black disabled:opacity-50">Yes, do it</button>
            <button disabled={busy} onClick={() => send('no')} className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white/70 disabled:opacity-50">No</button>
          </div>
        </div>
      )}
      {error && <div className="mt-2 text-sm text-status-declined">{error}</div>}

      <form onSubmit={(e) => { e.preventDefault(); send() }} className="mt-3 flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask or instruct… e.g. has Niel paid?  send 2 and 3  tell Clare we can start Monday"
          className="flex-1 rounded-xl border border-white/15 bg-neutral-900 px-4 py-3 text-sm text-brand-white outline-none focus:border-brand-yellow"
          autoFocus
        />
        <button disabled={busy || !text.trim()} className="rounded-xl bg-brand-yellow px-5 py-3 text-sm font-bold text-brand-black disabled:opacity-50">Send</button>
      </form>
    </div>
  )
}
