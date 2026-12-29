import { useEffect, useRef } from 'react'

// Touch/mouse signature pad. Calls onChange(dataUrl) when a stroke ends,
// and onChange('') when cleared. Restores an existing signature on mount.
export default function SignaturePad({ value, onChange }) {
  const canvasRef = useRef(null)
  const drawing = useRef(false)
  const last = useRef({ x: 0, y: 0 })
  const dirty = useRef(false)

  useEffect(() => {
    const canvas = canvasRef.current
    // Size the backing store to the displayed size, now and if the layout changes.
    const size = () => {
      const w = canvas.offsetWidth, h = canvas.offsetHeight
      if (!w || !h || (canvas.width === w && canvas.height === h)) return
      const keep = canvas.width && canvas.height && dirty.current ? canvas.toDataURL() : value
      canvas.width = w; canvas.height = h
      const ctx = canvas.getContext('2d')
      ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#000000'
      if (keep) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, w, h); img.src = keep }
    }
    size()
    const ro = new ResizeObserver(size); ro.observe(canvas)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function coords(e) {
    const rect = canvasRef.current.getBoundingClientRect()
    return {
      x: (e.clientX - rect.left) * (canvasRef.current.width / rect.width),
      y: (e.clientY - rect.top) * (canvasRef.current.height / rect.height),
    }
  }

  function start(e) {
    e.preventDefault()
    drawing.current = true
    last.current = coords(e)
    try { canvasRef.current.setPointerCapture(e.pointerId) } catch { /* older browsers */ }
  }
  function move(e) {
    if (!drawing.current) return
    e.preventDefault()
    const ctx = canvasRef.current.getContext('2d')
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#000000'
    const p = coords(e)
    ctx.beginPath()
    ctx.moveTo(last.current.x, last.current.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    last.current = p
    dirty.current = true
  }
  function end() {
    if (!drawing.current) return
    drawing.current = false
    if (dirty.current) onChange(canvasRef.current.toDataURL('image/png'))
  }

  function clear() {
    const canvas = canvasRef.current
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
    dirty.current = false
    onChange('')
  }

  return (
    <div>
      <canvas
        ref={canvasRef}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
        onPointerCancel={end}
        style={{ touchAction: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
        className="h-44 w-full rounded-xl border border-white/20 bg-white"
      />
      <button
        type="button"
        onClick={clear}
        className="mt-2 text-sm font-semibold text-brand-yellow"
      >
        Clear signature
      </button>
    </div>
  )
}
