import { useState } from 'react'
import {
  Field,
  Select,
  NumberInput,
  TextArea,
  OptionGrid,
} from '../../../components/form'
import PhotoUploader from '../../../components/PhotoUploader'
import MoistureMap from '../../../components/MoistureMap'
import {
  ROOM_NAMES,
  READING_TYPES,
  MATERIALS,
  ROOM_CONDITIONS,
} from '../../../lib/surveyOptions'

const ROOM_NAME_OPTS = ROOM_NAMES.map((n) => ({ value: n, label: n }))

const blankRoom = {
  name: '',
  moisture_reading: '',
  reading_type: '',
  material: '',
  relative_humidity: '',
  temperature: '',
  condition: '',
  notes: '',
}

export default function Step3Rooms({ job, data, patch }) {
  const rooms = data.room_readings ?? []
  const [editing, setEditing] = useState(rooms.length === 0 ? null : -1) // -1 = none open

  function save(next) {
    patch({ room_readings: next })
  }
  function updateRoom(i, field, value) {
    const next = rooms.map((r, idx) => (idx === i ? { ...r, [field]: value } : r))
    save(next)
  }
  function addRoom() {
    const next = [...rooms, { ...blankRoom }]
    save(next)
    setEditing(next.length - 1)
  }
  function deleteRoom(i) {
    const label = rooms[i]?.name || 'this room'
    if (
      !window.confirm(
        `Delete ${label}? This permanently removes its readings, notes and photos — it can't be undone.`
      )
    )
      return
    save(rooms.filter((_, idx) => idx !== i))
    setEditing(-1)
  }

  return (
    <div>
      {rooms.length === 0 && (
        <p className="mb-4 rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-white/50">
          No rooms added yet. Add a room for each space you take readings in.
        </p>
      )}

      <div className="space-y-3">
        {rooms.map((room, i) =>
          editing === i ? (
            <RoomEditor
              key={i}
              jobId={job.id}
              room={room}
              onChange={(field, value) => updateRoom(i, field, value)}
              onDone={() => setEditing(-1)}
              onDelete={() => deleteRoom(i)}
            />
          ) : (
            <RoomSummary
              key={i}
              room={room}
              onClick={() => setEditing(i)}
            />
          )
        )}
      </div>

      <button
        type="button"
        onClick={addRoom}
        className="mt-4 w-full rounded-xl border-2 border-dashed border-brand-yellow/50 py-3 text-base font-bold text-brand-yellow active:bg-brand-yellow/10"
      >
        + Add {rooms.length ? 'Another ' : ''}Room
      </button>

      {/* Optional visual moisture mapping — colour-coded wall diagrams for the report */}
      <div className="mt-8 border-t border-white/10 pt-5">
        <h3 className="text-sm font-bold uppercase tracking-wider text-white/50">
          Moisture mapping <span className="font-normal normal-case text-white/40">(optional)</span>
        </h3>
        <p className="mb-3 mt-1 text-xs text-white/40">
          Map a wall visually — tap cells dry/damp and add readings. Appears as a colour-coded diagram in the report.
        </p>
        <MoistureMap
          value={data.moisture_maps ?? []}
          onChange={(next) => patch({ moisture_maps: next })}
        />
      </div>
    </div>
  )
}

function RoomSummary({ room, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 p-4 text-left active:bg-white/10"
    >
      <div>
        <p className="text-base font-bold text-brand-white">
          {room.name || 'Unnamed room'}
        </p>
        <p className="text-sm text-white/50">
          {[
            room.moisture_reading !== '' && room.moisture_reading != null
              ? `${room.moisture_reading}% moisture`
              : null,
            room.condition || null,
          ]
            .filter(Boolean)
            .join(' · ') || 'Tap to add readings'}
        </p>
      </div>
      <span className="text-sm font-semibold text-brand-yellow">Edit</span>
    </button>
  )
}

function RoomEditor({ jobId, room, onChange, onDone, onDelete }) {
  return (
    <div className="rounded-xl border border-brand-yellow/40 bg-white/5 p-4">
      <Field label="Room / area" hint="Pick one or type your own — e.g. Flat 1, Flat 2, Basement">
        <input
          list="room-name-suggestions"
          value={room.name ?? ''}
          onChange={(e) => onChange('name', e.target.value)}
          placeholder="e.g. Living Room, Flat 1, Basement"
          className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-base text-brand-white outline-none focus:border-brand-yellow placeholder-white/30"
        />
        <datalist id="room-name-suggestions">
          {ROOM_NAMES.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Moisture %">
          <NumberInput
            value={room.moisture_reading}
            onChange={(e) => onChange('moisture_reading', e.target.value)}
            placeholder="0–100"
          />
        </Field>
        <Field label="Reading type">
          <Select
            options={READING_TYPES}
            value={room.reading_type}
            onChange={(e) => onChange('reading_type', e.target.value)}
          />
        </Field>
      </div>

      <Field label="Material tested">
        <Select
          options={MATERIALS}
          value={room.material}
          onChange={(e) => onChange('material', e.target.value)}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Relative humidity %">
          <NumberInput
            value={room.relative_humidity}
            onChange={(e) => onChange('relative_humidity', e.target.value)}
          />
        </Field>
        <Field label="Temperature °C">
          <NumberInput
            value={room.temperature}
            onChange={(e) => onChange('temperature', e.target.value)}
          />
        </Field>
      </div>

      <Field label="Condition">
        <OptionGrid
          cols={2}
          options={ROOM_CONDITIONS}
          value={room.condition}
          onChange={(v) => onChange('condition', v)}
        />
      </Field>

      <Field label="Notes">
        <TextArea
          rows={3}
          value={room.notes}
          onChange={(e) => onChange('notes', e.target.value)}
          placeholder="Anything notable about this room"
        />
      </Field>

      <Field label="Room photos">
        <PhotoUploader jobId={jobId} roomName={room.name} compact />
      </Field>

      <div className="flex gap-3">
        <button
          type="button"
          onClick={onDelete}
          className="rounded-xl border border-status-declined/40 px-4 py-3 text-sm font-semibold text-status-declined active:bg-status-declined/10"
        >
          Delete
        </button>
        <button
          type="button"
          onClick={onDone}
          className="flex-1 rounded-xl bg-brand-yellow py-3 text-base font-bold text-brand-black active:brightness-95"
        >
          Done
        </button>
      </div>
    </div>
  )
}
