import { useState } from 'react'
import { useStore, addDivision } from '../../data/store'
import { useDivision } from '../../context/DivisionContext'
import { pipelineFor } from '../../lib/status'
import { Card, PageHeader, Button, Pill, Modal } from '../../components/ui'
import { Field, TextInput } from '../../components/form'

// Owner only. The umbrella: adding a division here gives it a switcher entry,
// an empty board with the default pipeline, its own rate card and its own
// four integration slots. Drainage and Maintenance go in this way.
export default function Divisions() {
  const s = useStore()
  const { select } = useDivision()
  const [adding, setAdding] = useState(false)

  return (
    <>
      <PageHeader title="Divisions" subtitle="One platform. Add a division and everything picks it up."
        actions={<Button onClick={() => setAdding(true)}>Add a division</Button>} />

      <div className="space-y-5">
        {s.divisions.map((d) => {
          const jobs = s.jobs.filter((j) => j.division_id === d.id)
          const people = s.members.filter((m) => m.division_id === d.id)
          const ints = s.integrations.filter((i) => i.division_id === d.id)
          return (
            <Card key={d.id} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 px-5 py-4" style={{ borderLeft: `3px solid ${d.accent}` }}>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-extrabold text-white">{d.name}</h2>
                  <p className="text-xs text-white/45">{d.legal_entity} · VAT {d.vat_rate}% · jobs {d.settings.job_prefix}-…</p>
                </div>
                <Pill tone={d.active ? 'green' : 'grey'}>{d.active ? 'Active' : 'Paused'}</Pill>
                <Button variant="ghost" size="sm" onClick={() => select(d.id)}>Open</Button>
              </div>
              <div className="grid gap-4 border-t border-white/10 px-5 py-4 sm:grid-cols-4">
                <N label="Jobs" v={jobs.length} c={d.accent} />
                <N label="People" v={people.length} c={d.accent} />
                <N label="Integrations" v={`${ints.filter((i) => i.connected).length}/${ints.length}`} c={d.accent} />
                <N label="Field role" v={d.settings.field_label} c={d.accent} />
              </div>
              <div className="border-t border-white/10 px-5 py-3">
                <div className="flex flex-wrap gap-1.5">
                  {pipelineFor(d.slug).map((st) => <span key={st.key} className="rounded-md bg-white/5 px-2 py-1 text-[11px] text-white/60">{st.label}</span>)}
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      {adding && <AddDivision onClose={() => setAdding(false)} onAdded={(d) => { select(d.id) }} />}
    </>
  )
}

function N({ label, v, c }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">{label}</p>
      <p className="mt-1 text-xl font-extrabold tabular" style={{ color: c }}>{v}</p>
    </div>
  )
}

const SWATCHES = ['#34d399', '#fb923c', '#a78bfa', '#f472b6', '#60a5fa', '#facc15']

function AddDivision({ onClose, onAdded }) {
  const [f, setF] = useState({ name: '', legal_entity: 'HUBB Group Maintenance Ltd', accent: SWATCHES[0], field_label: 'Engineer', job_prefix: '' })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const ok = f.name && f.legal_entity && f.job_prefix
  const save = async () => { const d = await addDivision(f); onAdded(d); onClose() }
  return (
    <Modal open title="New division" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok} onClick={save}>Create</Button></>}>
      <Field label="Name"><TextInput value={f.name} onChange={(e) => { set('name')(e); if (!f.job_prefix || f.job_prefix.length <= 2) setF((x) => ({ ...x, name: e.target.value, job_prefix: e.target.value.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() })) }} placeholder="Drainage" autoFocus /></Field>
      <Field label="Legal entity" hint="Which company invoices this work."><TextInput value={f.legal_entity} onChange={set('legal_entity')} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Job prefix"><TextInput value={f.job_prefix} onChange={set('job_prefix')} className="uppercase" maxLength={3} /></Field>
        <Field label="Field staff are called"><TextInput value={f.field_label} onChange={set('field_label')} /></Field>
      </div>
      <Field label="Accent">
        <div className="flex gap-2">
          {SWATCHES.map((c) => (
            <button key={c} onClick={() => setF((x) => ({ ...x, accent: c }))} aria-label={c}
              className={`h-9 w-9 rounded-full border-2 ${f.accent === c ? 'border-white' : 'border-transparent'}`} style={{ backgroundColor: c }} />
          ))}
        </div>
      </Field>
    </Modal>
  )
}
