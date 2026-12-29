import { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useStore, createJob } from '../../data/store'
import { fieldStaffIn, crewFor, crewLabel } from '../../data/queries'
import { isWorks } from '../../lib/status'
import { useDivision } from '../../context/DivisionContext'
import { useAuth } from '../../context/AuthContext'
import { todayISO } from '../../lib/dates'
import { Card, PageHeader, Button } from '../../components/ui'
import { Field, TextInput, TextArea, Select, OptionGrid } from '../../components/form'

// Manual booking. Jobs normally arrive from GHL the moment they're booked
// there; this is for the odd one keyed in by hand. It still needs a slot -
// a job on this platform is a booked job.
export default function NewJob() {
  const s = useStore()
  const { profile } = useAuth()
  const { division } = useDivision()
  const navigate = useNavigate()
  const prefill = useLocation().state?.prefill || {}
  const works = isWorks(division.slug)
  const staff = works ? crewFor(s, division.id) : fieldStaffIn(s, division.id)
  const [f, setF] = useState({
    customer_name: '', customer_phone: '', customer_email: '', address: '', postcode: '',
    source: 'Phone', priority: 'standard', reported: '',
    assigned_to: '', scheduled_date: works ? '' : todayISO(), scheduled_time: '', works_days: '1',
    ...prefill,
  })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }))
  const ok = f.customer_name && f.address && f.postcode && (works || (f.customer_phone && f.scheduled_date))

  const save = async () => {
    const fields = { ...f, assigned_to: f.assigned_to || null, scheduled_date: f.scheduled_date || null, scheduled_time: f.scheduled_time || null }
    if (works) { fields.works_days = Math.max(1, Number(f.works_days) || 1); fields.scheduled_time = null } else delete fields.works_days
    const job = await createJob(division.id, fields, profile.id)
    navigate(`/office/job/${job.id}`)
  }

  return (
    <>
      <PageHeader title={works ? 'Add works' : 'Manual job'} subtitle={works ? `${division.name} - works normally arrive from the survey app when a quote is accepted; this is for a job booked straight in` : `${division.name} - jobs normally arrive from GHL when they're booked; this is for one keyed in by hand`} />
      <div className="grid gap-5 lg:grid-cols-5">
        <Card className="p-5 lg:col-span-3">
          <h2 className="mb-4 text-sm font-bold text-white">Customer and property</h2>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <Field label="Customer name"><TextInput value={f.customer_name} onChange={set('customer_name')} autoFocus /></Field>
            <Field label="Phone"><TextInput value={f.customer_phone} onChange={set('customer_phone')} inputMode="tel" /></Field>
            <Field label="Email" className="sm:col-span-2"><TextInput value={f.customer_email} onChange={set('customer_email')} inputMode="email" /></Field>
            <Field label="Address"><TextInput value={f.address} onChange={set('address')} /></Field>
            <Field label="Postcode"><TextInput value={f.postcode} onChange={set('postcode')} className="uppercase" /></Field>
          </div>
          <Field label={works ? 'What the works are' : "What's been reported"} hint={works ? 'The crew sees this; add priced scope lines on the job page.' : 'Goes to the engineer word for word.'}>
            <TextArea rows={3} value={f.reported} onChange={set('reported')} />
          </Field>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <Field label="Priority">
              <OptionGrid cols={3} value={f.priority} onChange={set('priority')}
                options={[{ value: 'standard', label: 'Standard' }, { value: 'urgent', label: 'Urgent' }, { value: 'emergency', label: 'Emergency' }]} />
            </Field>
            <Field label="Source">
              <Select value={f.source} onChange={set('source')}
                options={['Phone', 'Google Ads', 'Website form', 'Loss adjuster', 'Housing association', 'Letting agent', 'Repeat customer'].map((v) => ({ value: v, label: v }))} />
            </Field>
          </div>
        </Card>

        <div className="space-y-5 lg:col-span-2">
          <Card className="p-5">
            <h2 className="text-sm font-bold text-white">{works ? 'The works' : 'The booking'}</h2>
            <p className="mb-4 text-xs text-white/45">{works ? 'Dates and crew can wait - the job starts at "Accepted - plan it" and you book it from the job page.' : 'A slot is required. The engineer can be picked now or from the dashboard.'}</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={works ? 'Start (optional)' : 'Date'}><TextInput type="date" value={f.scheduled_date} onChange={set('scheduled_date')} /></Field>
              {works ? <Field label="Days on site"><TextInput type="number" min="1" step="1" value={f.works_days} onChange={set('works_days')} /></Field>
                : <Field label="Time"><TextInput type="time" value={f.scheduled_time} onChange={set('scheduled_time')} /></Field>}
            </div>
            <Field label={works ? 'Crew (optional)' : division.settings.field_label}>
              <Select value={f.assigned_to} onChange={set('assigned_to')} placeholder={works ? 'Book later' : 'Assign later'}
                options={staff.map((m) => ({ value: m.profile_id, label: works ? crewLabel(m) : m.person.full_name }))} />
            </Field>
          </Card>
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => navigate(-1)}>Cancel</Button>
            <Button className="flex-[2]" disabled={!ok} onClick={save}>
              {works ? 'Add the works' : f.assigned_to ? 'Book and assign' : 'Book job'}
            </Button>
          </div>
        </div>
      </div>
    </>
  )
}
