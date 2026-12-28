import { useState } from 'react'
import { useStore, addTimeEntry, addMaterial } from '../data/store'
import { fieldStaffIn } from '../data/queries'
import { useAuth } from '../context/AuthContext'
import { todayISO, hoursBetween } from '../lib/dates'
import { Modal, Button } from './ui'
import { Field, Select, TextInput, NumberInput, OptionGrid } from './form'

// Office corrections: add a time entry or a material to a job by hand.

export function TimeEntryModal({ job, onClose }) {
  const s = useStore()
  const { profile } = useAuth()
  const staff = fieldStaffIn(s, job.division_id)
  const [f, setF] = useState({ profile_id: job.assigned_to || '', date: todayISO(), start: '', end: '', kind: 'on_site', billable: 'yes', out_of_hours: false, note: '' })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }))
  const hours = hoursBetween(f.start, f.end)
  const ok = f.profile_id && f.date && hours > 0
  const save = () => {
    addTimeEntry(job.id, { ...f, billable: f.billable === 'yes', out_of_hours: f.out_of_hours === 'yes' }, profile.id)
    onClose()
  }
  return (
    <Modal open title="Add time" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok} onClick={save}>Add {hours ? `${hours} hr` : ''}</Button></>}>
      <Field label="Who"><Select value={f.profile_id} onChange={set('profile_id')} placeholder="Choose" options={staff.map((m) => ({ value: m.profile_id, label: m.person.full_name }))} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Date"><TextInput type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="From"><TextInput type="time" value={f.start} onChange={set('start')} /></Field>
        <Field label="To"><TextInput type="time" value={f.end} onChange={set('end')} /></Field>
      </div>
      <Field label="What"><OptionGrid cols={2} value={f.kind} onChange={set('kind')} options={[{ value: 'on_site', label: 'On site' }, { value: 'other', label: 'Other' }]} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Billable to the customer"><OptionGrid cols={2} value={f.billable} onChange={set('billable')} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} /></Field>
        <Field label="Out of hours"><OptionGrid cols={2} value={f.out_of_hours === 'yes' ? 'yes' : 'no'} onChange={(v) => setF((x) => ({ ...x, out_of_hours: v }))} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} /></Field>
      </div>
      <Field label="Note"><TextInput value={f.note} onChange={set('note')} placeholder="Optional" /></Field>
    </Modal>
  )
}

export function MaterialModal({ job, onClose }) {
  const { profile } = useAuth()
  const [f, setF] = useState({ description: '', supplier: '', qty: 1, unit_cost: '' })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const ok = f.description && Number(f.unit_cost) >= 0 && Number(f.qty) > 0
  const save = () => { addMaterial(job.id, { ...f, qty: Number(f.qty), unit_cost: Number(f.unit_cost) || 0 }, profile.id); onClose() }
  return (
    <Modal open title="Add a material" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok} onClick={save}>Add</Button></>}>
      <Field label="Item"><TextInput value={f.description} onChange={set('description')} autoFocus placeholder="Isolation valve 15mm" /></Field>
      <Field label="Supplier"><TextInput value={f.supplier} onChange={set('supplier')} placeholder="Screwfix, van stock…" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Qty"><NumberInput min="1" value={f.qty} onChange={set('qty')} /></Field>
        <Field label="Unit cost, ex VAT"><NumberInput min="0" step="0.01" value={f.unit_cost} onChange={set('unit_cost')} placeholder="0.00" /></Field>
      </div>
    </Modal>
  )
}
