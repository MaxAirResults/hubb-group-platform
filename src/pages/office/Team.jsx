import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore, setMembership, addPerson } from '../../data/store'
import { teamIn, membershipsOf } from '../../data/queries'
import { useDivision } from '../../context/DivisionContext'
import { useAuth } from '../../context/AuthContext'
import { Card, PageHeader, Button, Pill, Modal, Empty } from '../../components/ui'
import { Field, TextInput, Select } from '../../components/form'

const ROLES = [
  { value: 'admin', label: 'Admin - runs the division' },
  { value: 'manager', label: 'Manager - office' },
  { value: 'engineer', label: 'Engineer - field' },
  { value: 'surveyor', label: 'Surveyor - field' },
]

// This page IS the division_members table. What you set here is what
// row-level security will enforce.
export default function Team() {
  const s = useStore()
  const { division, isAll, divisionId } = useDivision()
  const [adding, setAdding] = useState(false)
  const scope = isAll ? null : divisionId

  const rows = isAll
    ? s.people.map((p) => ({ person: p, memberships: membershipsOf(s, p.id) })).filter((r) => r.memberships.length || r.person.is_group_owner)
    : teamIn(s, scope).map((m) => ({ person: m.person, memberships: [m] }))

  return (
    <>
      <PageHeader title="Team"
        subtitle={isAll ? 'Everyone in the group and which divisions they can see' : `${division.name} - ${rows.length} people`}
        actions={<Button onClick={() => setAdding(true)}>Add someone</Button>} />

      <Card>
        {rows.length ? rows.map(({ person, memberships }) => (
          <div key={person.id} className="flex flex-wrap items-center gap-4 border-b border-white/5 px-5 py-4 last:border-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-extrabold text-white">{person.full_name.charAt(0)}</span>
            <Link to={`/office/person/${person.id}`} className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-bold text-white hover:underline">{person.full_name}{person.is_group_owner && <Pill tone="green">Group owner</Pill>}</p>
              <p className="truncate text-xs text-white/40">{person.email}</p>
            </Link>
            <div className="flex flex-wrap items-center gap-1.5">
              {person.is_group_owner ? <Pill>Every division</Pill> : memberships.map((m) => {
                const d = s.divisions.find((x) => x.id === m.division_id)
                return (
                  <span key={m.division_id} className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ backgroundColor: `${d?.accent}24`, color: d?.accent }}>
                    {isAll ? `${d?.name} · ` : ''}{m.role}
                  </span>
                )
              })}
              {!isAll && !person.is_group_owner && (
                <button onClick={() => setMembership(scope, person.id, null)} className="ml-1 text-[11px] text-white/30 hover:text-red-300">remove</button>
              )}
            </div>
          </div>
        )) : <Empty>Nobody in this division yet.</Empty>}
      </Card>

      <p className="mt-4 text-xs leading-relaxed text-white/40">
        A person's badges are their access. The database reads the same membership, so an engineer here cannot load
        another division's job even by guessing its URL. The switcher only chooses what you look at. Engineer pay is a share of each
        invoice, set per division on the Rates page - nothing per person.
      </p>

      {adding && <AddModal division={division} divisions={isAll ? s.divisions.filter((d) => d.active) : null} onClose={() => setAdding(false)} />}
    </>
  )
}

function AddModal({ division: initial, divisions, onClose }) {
  const s = useStore()
  const { isLive } = useAuth()
  // In the group view the form picks the division; otherwise it's the active one.
  const [divisionId, setDivisionId] = useState(initial?.id || divisions?.[0]?.id || '')
  const [extra, setExtra] = useState([]) // further divisions ticked in the group view
  const division = s.divisions.find((d) => d.id === divisionId) || initial || divisions?.[0]
  const allTargets = [division?.id, ...extra].filter(Boolean)
  const existing = s.people.filter((p) => !p.is_group_owner && !s.members.some((m) => m.division_id === division.id && m.profile_id === p.id))
  const [mode, setMode] = useState(existing.length ? 'existing' : 'new')
  const [pick, setPick] = useState('')
  const [role, setRole] = useState(division?.settings.field_role || 'engineer')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = mode === 'existing' ? pick : name && email && (!isLive || password.length >= 8)

  const [note, setNote] = useState('')
  const save = async () => {
    setBusy(true); setNote('')
    try {
      if (mode === 'existing') { for (const d of allTargets) await setMembership(d, pick, role) }
      else {
        const p = await addPerson({ full_name: name, email, phone, password, division_ids: allTargets, role })
        if (!isLive) for (const d of allTargets) await setMembership(d, p.id, role)
      }
      onClose()
    } catch (e) { setNote(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal open title={divisions ? 'Add someone' : `Add to ${division.name}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok || busy} onClick={save}>{busy ? 'Adding…' : 'Add'}</Button></>}>
      {divisions && (
        <Field label="Divisions" hint="Tick every division they should see. Same role in each; change a role per division afterwards from that division's Team page.">
          <div className="grid grid-cols-2 gap-2">
            {divisions.map((d) => {
              const on = allTargets.includes(d.id)
              return (
                <button key={d.id} type="button"
                  onClick={() => { if (d.id === divisionId) return; setExtra((x) => (on ? x.filter((id) => id !== d.id) : [...x, d.id])) }}
                  className={`flex min-h-12 items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold ${on ? 'text-black' : 'border-white/15 bg-white/5 text-white'}`}
                  style={on ? { backgroundColor: d.accent, borderColor: d.accent } : undefined}>
                  {d.name}<span className={`flex h-5 w-5 items-center justify-center rounded-md border-2 text-xs ${on ? 'border-black bg-black text-white' : 'border-white/30'}`}>{on ? '✓' : ''}</span>
                </button>
              )
            })}
          </div>
          {divisions.length > 1 && <p className="mt-1.5 text-[11px] text-white/40">The first is the one they open by default - <button type="button" className="underline" onClick={() => { const next = divisions.find((d) => d.id !== divisionId); if (next) { setExtra((x) => [...x.filter((id) => id !== next.id), divisionId]); setDivisionId(next.id); setPick('') } }}>swap</button>.</p>}
        </Field>
      )}
      <div className="mb-4 flex gap-1 rounded-xl bg-white/5 p-1">
        {[['existing', 'Someone already here'], ['new', 'New person']].map(([k, l]) => (
          <button key={k} onClick={() => setMode(k)} className={`flex-1 rounded-lg py-2 text-xs font-semibold ${mode === k ? 'accent-bg text-black' : 'text-white/60'}`}>{l}</button>
        ))}
      </div>
      {mode === 'existing' ? (
        <Field label="Person">
          <Select value={pick} onChange={(e) => setPick(e.target.value)} placeholder="Choose"
            options={existing.map((p) => ({ value: p.id, label: p.full_name }))} />
          {!existing.length && <p className="mt-1 text-xs text-white/40">Everyone is already in {division.name}.</p>}
        </Field>
      ) : (
        <>
          <Field label="Full name"><TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <Field label="Email" hint="This is their login."><TextInput value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" autoComplete="off" /></Field>
          <Field label="Mobile"><TextInput value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></Field>
          {isLive && (
            <Field label="Starting password" hint="At least 8 characters. Tell them this; they can change it with “Forgot your password?”.">
              <TextInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </Field>
          )}
        </>
      )}
      <Field label={`Role in ${division.name}`}>
        <Select value={role} onChange={(e) => setRole(e.target.value)} options={ROLES} />
      </Field>
      {note && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{note}</p>}
    </Modal>
  )
}
