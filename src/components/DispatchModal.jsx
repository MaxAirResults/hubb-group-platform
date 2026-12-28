import { useState } from 'react'
import { useStore, dispatchJob } from '../data/store'
import { crewFor, crewLabel, divisionById } from '../data/queries'
import { useAuth } from '../context/AuthContext'
import { todayISO, fmtDay } from '../lib/dates'
import { Modal, Button } from './ui'
import { Field, Select, TextInput } from './form'

// Put an engineer on a booked job. The date and time are already there from
// the GHL booking; they can be moved here if the customer agrees a new slot.
export default function DispatchModal({ job, open, onClose }) {
  const s = useStore()
  const { profile } = useAuth()
  const division = divisionById(s, job?.division_id)
  const staff = crewFor(s, job?.division_id)
  const [who, setWho] = useState(job?.assigned_to || '')
  const [date, setDate] = useState((job?.return_requested && job.return_date) || job?.scheduled_date || todayISO())
  const [time, setTime] = useState((job?.return_requested && job.return_time) || job?.scheduled_time || '')
  const [helper, setHelper] = useState(job?.helper_id || '')

  if (!job) return null
  const ok = who && date

  const save = () => {
    dispatchJob(job.id, { assigned_to: who, scheduled_date: date, scheduled_time: time, helper_id: helper === who ? '' : helper }, profile.id)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={job.return_requested ? 'Book the return visit' : job.assigned_to ? 'Reassign or move' : 'Assign an engineer'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!ok} onClick={save}>{job.return_requested ? 'Book it in' : job.assigned_to ? 'Save' : 'Assign'}</Button>
        </>
      }
    >
      <p className="mb-1 text-sm text-white/60">{job.customer_name} · {job.address}, {job.postcode}</p>
      {job.return_requested && <p className="mb-4 text-xs text-amber-200/80">The engineer asked for {job.return_date ? fmtDay(job.return_date) : 'a date'}{job.return_time ? ` at ${job.return_time}` : ''}. Agree it with the customer, change it here if needed, then book it in.{job.ghl_contact_id ? ' A new appointment goes onto the customer in GHL, so GHL sends them the confirmation.' : ''}</p>}
      {!job.return_requested && job.ghl_appointment_id && (
        <p className="mb-4 text-xs text-white/35">Slot came from the GHL booking. Moving it here moves the GHL appointment too.</p>
      )}
      <Field label={division?.settings.field_label ?? 'Engineer'}>
        <Select
          value={who}
          onChange={(e) => setWho(e.target.value)}
          placeholder="Choose someone"
          options={staff.map((m) => ({ value: m.profile_id, label: crewLabel(m) }))}
        />
      </Field>
      <Field label="Second engineer" hint="Optional. Charged to the customer per hour on top; they get their share of the day. The lead can still change this on the job sheet.">
        <Select
          value={helper}
          onChange={(e) => setHelper(e.target.value === 'none' ? '' : e.target.value)}
          placeholder="Optional"
          options={[{ value: 'none', label: 'Nobody - just the lead' }, ...staff.filter((m) => m.profile_id !== who).map((m) => ({ value: m.profile_id, label: crewLabel(m) }))]}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Time"><TextInput type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
