import { useEffect, useRef, useState } from 'react'
import { apiCall } from '../lib/api'
import { useDivision } from '../context/DivisionContext'
import { SparkIcon } from './icons'

const SUGGEST = ["What's on today?", 'Who owes us money?', 'Which quotes are waiting for approval?', "Show me David's free surveys this week", 'What did we invoice last month?']

// One assistant for the whole office, from any page. Read-only: it looks things
// up and explains; it never sends or changes anything.
export default function AssistantDrawer() {
  const { division, divisionId, isAll } = useDivision()
  const [open, setOpen] = useState(false)
  const [turns, setTurns] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const endRef = useRef(null)
  useEffect(() => { if (open) apiCall('/api/pc/assist', { method: 'GET' }).then((r) => setTurns(r.turns || [])).catch(() => {}) }, [open])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [turns, busy])
  const ask = async (q) => {
    const t = (q ?? text).trim(); if (!t || busy) return
    setText(''); setErr(''); setBusy(true)
    setTurns((p) => [...p, { role: 'user', text: t }])
    try { const r = await apiCall('/api/pc/assist', { method: 'POST', body: { text: t, division_id: isAll ? null : divisionId } }); setTurns((p) => [...p, { role: 'assistant', text: r.reply }]) }
    catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const reset = async () => { setBusy(true); try { await apiCall('/api/pc/assist', { method: 'POST', body: { text: 'Hello', reset: true } }); setTurns([]) } catch { /* ignore */ } finally { setBusy(false) } }
  return (
    <>
      <button onClick={() => setOpen(true)} title="Ask the assistant" className="fixed bottom-5 right-5 z-30 flex h-12 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-black shadow-xl hover:bg-white/90">
        <SparkIcon width="16" height="16" /> Ask
      </button>
      {open && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={() => setOpen(false)}>
          <div className="flex h-full w-full max-w-md flex-col border-l border-white/10 bg-neutral-950 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div><p className="text-sm font-bold">Assistant</p><p className="text-[11px] text-white/45">{isAll ? 'Across every division' : division?.name} · looks things up, never sends or changes anything</p></div>
              <div className="flex gap-2"><button onClick={reset} className="text-xs text-white/50 hover:text-white">New chat</button><button onClick={() => setOpen(false)} className="text-sm text-white/50 hover:text-white">✕</button></div>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {turns.length === 0 && (
                <div className="space-y-2">
                  <p className="text-sm text-white/60">Ask about any customer, job, quote, booking, invoice or pay. Try:</p>
                  {SUGGEST.map((s) => <button key={s} onClick={() => ask(s)} className="block w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left text-sm hover:bg-white/10">{s}</button>)}
                </div>
              )}
              {turns.map((t, i) => (
                <div key={i} className={`max-w-[92%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${t.role === 'user' ? 'ml-auto bg-white text-black' : 'bg-white/10 text-white'}`}>{t.text}</div>
              ))}
              {busy && <div className="w-fit rounded-2xl bg-white/10 px-3.5 py-2.5 text-sm text-white/60">Looking…</div>}
              {err && <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{err}</p>}
              <div ref={endRef} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); ask() }} className="flex gap-2 border-t border-white/10 p-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask anything about the business" className="flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm outline-none focus:border-white/40" />
              <button disabled={busy || !text.trim()} className="rounded-xl bg-white px-4 text-sm font-bold text-black disabled:opacity-40">Ask</button>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
