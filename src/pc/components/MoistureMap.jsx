import { useState } from 'react'

// Optional visual moisture map. The surveyor adds a wall, taps cells to mark
// them Dry (green) or Damp (red), and records a surface temperature on each
// (plus a moisture % on damp cells). The coloured grid renders into the report.
//
// Data shape (stored on survey_data.moisture_maps):
//   [{ id, label, cols, rows, cells: { "r-c": { state:'dry'|'damp', temp, moisture } } }]

const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()))

export default function MoistureMap({ value = [], onChange }) {
  const walls = Array.isArray(value) ? value : []
  const [sel, setSel] = useState(null) // { w, key }

  const commit = (next) => onChange(next)
  const setWall = (i, patch) =>
    commit(walls.map((w, idx) => (idx === i ? { ...w, ...patch } : w)))

  function addWall() {
    commit([...walls, { id: uid(), label: '', cols: 4, rows: 3, cells: {} }])
  }
  function removeWall(i) {
    commit(walls.filter((_, idx) => idx !== i))
    setSel(null)
  }
  // Tap cycles: unset → dry → damp → unset.
  function cycle(i, key) {
    const w = walls[i]
    const cur = w.cells[key]?.state
    const next = !cur ? 'dry' : cur === 'dry' ? 'damp' : null
    const cells = { ...w.cells }
    if (!next) delete cells[key]
    else cells[key] = { ...(cells[key] || {}), state: next }
    setWall(i, { cells })
    setSel(next ? { w: i, key } : null)
  }
  function setField(i, key, field, val) {
    const w = walls[i]
    const cells = { ...w.cells, [key]: { ...(w.cells[key] || { state: 'dry' }), [field]: val } }
    setWall(i, { cells })
  }
  function resize(i, field, delta) {
    const w = walls[i]
    const v = Math.min(8, Math.max(1, (w[field] || 1) + delta))
    setWall(i, { [field]: v })
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 text-xs text-white/60">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-status-approved" /> Dry</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-status-declined" /> Damp</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-white/10" /> Not assessed</span>
      </div>

      {walls.map((w, i) => (
        <div key={w.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
          <div className="mb-2 flex items-center gap-2">
            <input
              value={w.label ?? ''}
              onChange={(e) => setWall(i, { label: e.target.value })}
              placeholder="Wall / area name — e.g. Living room, front external wall"
              className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-brand-white placeholder-white/30 outline-none focus:border-brand-yellow"
            />
            <button type="button" onClick={() => removeWall(i)} className="shrink-0 text-xs font-semibold text-status-declined">Remove</button>
          </div>

          {/* size controls */}
          <div className="mb-2 flex items-center gap-3 text-xs text-white/50">
            <span>Grid:</span>
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => resize(i, 'cols', -1)} className="h-6 w-6 rounded border border-white/15">−</button>
              {w.cols} cols
              <button type="button" onClick={() => resize(i, 'cols', 1)} className="h-6 w-6 rounded border border-white/15">+</button>
            </span>
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => resize(i, 'rows', -1)} className="h-6 w-6 rounded border border-white/15">−</button>
              {w.rows} rows
              <button type="button" onClick={() => resize(i, 'rows', 1)} className="h-6 w-6 rounded border border-white/15">+</button>
            </span>
          </div>

          {/* grid */}
          <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${w.cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: w.rows }).flatMap((_, r) =>
              Array.from({ length: w.cols }).map((__, c) => {
                const key = `${r}-${c}`
                const cell = w.cells[key]
                const bg = cell?.state === 'dry' ? 'bg-status-approved' : cell?.state === 'damp' ? 'bg-status-declined' : 'bg-white/10'
                const isSel = sel && sel.w === i && sel.key === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => cycle(i, key)}
                    className={`relative flex aspect-square flex-col items-center justify-center rounded-sm text-[9px] font-bold leading-tight text-brand-black ${bg} ${isSel ? 'ring-2 ring-brand-yellow' : ''}`}
                  >
                    {cell?.temp ? <span>{cell.temp}°</span> : null}
                    {cell?.state === 'damp' && cell?.moisture ? <span>{cell.moisture}%</span> : null}
                  </button>
                )
              })
            )}
          </div>

          {/* selected cell editor */}
          {sel && sel.w === i && w.cells[sel.key] && (
            <div className="mt-3 rounded-lg border border-brand-yellow/30 bg-brand-yellow/5 p-2">
              <p className="mb-2 text-xs font-semibold text-white/60">
                Selected cell — {w.cells[sel.key].state === 'damp' ? 'Damp' : 'Dry'} (tap again to change)
              </p>
              <div className="flex gap-2">
                <label className="flex-1 text-xs text-white/50">
                  Surface temp °C
                  <input
                    type="number" inputMode="decimal"
                    value={w.cells[sel.key].temp ?? ''}
                    onChange={(e) => setField(i, sel.key, 'temp', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-sm text-brand-white outline-none focus:border-brand-yellow"
                  />
                </label>
                {w.cells[sel.key].state === 'damp' && (
                  <label className="flex-1 text-xs text-white/50">
                    Moisture %
                    <input
                      type="number" inputMode="decimal"
                      value={w.cells[sel.key].moisture ?? ''}
                      onChange={(e) => setField(i, sel.key, 'moisture', e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-sm text-brand-white outline-none focus:border-brand-yellow"
                    />
                  </label>
                )}
              </div>
            </div>
          )}
          <p className="mt-2 text-[11px] text-white/40">Tap a cell: once = dry (green), twice = damp (red), third = clear. Then add the temperature{`/`}moisture.</p>
        </div>
      ))}

      <button
        type="button"
        onClick={addWall}
        className="w-full rounded-xl border-2 border-dashed border-brand-yellow/40 py-2.5 text-sm font-bold text-brand-yellow active:bg-brand-yellow/10"
      >
        + Add a wall to map
      </button>
    </div>
  )
}
