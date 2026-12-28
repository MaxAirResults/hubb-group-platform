import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import Spinner from '../../components/Spinner'

const ROLES = ['surveyor', 'engineer', 'admin', 'owner', 'manager']

export default function Users() {
  const { role, user } = useAuth()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [inviting, setInviting] = useState(false)
  const [resetting, setResetting] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('pc_profiles')
      .select('*')
      .order('full_name', { ascending: true })
    if (error) setError(error.message)
    setRows(data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (!['admin', 'owner', 'manager'].includes(role)) {
    return (
      <div className="p-8">
        <h1 className="text-2xl font-extrabold text-brand-white">Users</h1>
        <p className="mt-4 rounded-xl border border-white/10 bg-white/5 p-5 text-sm text-white/50">
          This section is available to managers only.
        </p>
      </div>
    )
  }

  async function changeRole(id, newRole) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, role: newRole } : r)))
    const { error } = await supabase.from('pc_profiles').update({ role: newRole }).eq('id', id)
    if (error) { setError(error.message); load() }
  }

  async function toggleActive(u) {
    const next = u.active === false
    setRows((prev) => prev.map((r) => (r.id === u.id ? { ...r, active: next } : r)))
    const { error } = await supabase.from('pc_profiles').update({ active: next }).eq('id', u.id)
    if (error) { setError(error.message); load() }
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-brand-white">
          Users <span className="ml-2 text-lg font-semibold text-white/40">({rows.length})</span>
        </h1>
        <button
          onClick={() => setInviting(true)}
          className="rounded-xl bg-brand-yellow px-5 py-2.5 text-sm font-bold text-brand-black active:brightness-95"
        >
          + Invite user
        </button>
      </div>

      {error && <p className="mb-4 rounded-lg bg-status-declined/15 px-3 py-2 text-sm text-status-declined">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-16"><Spinner light /></div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-white/5 text-xs uppercase tracking-wider text-white/50">
              <tr>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.map((u) => (
                <tr key={u.id} className={`bg-neutral-950 ${u.active === false ? 'opacity-50' : ''}`}>
                  <td className="px-4 py-3 font-semibold text-brand-white">
                    {u.full_name}{u.id === user.id && <span className="text-white/40"> (you)</span>}
                  </td>
                  <td className="px-4 py-3 text-white/70">{u.email}</td>
                  <td className="px-4 py-3">
                    <select
                      value={u.role}
                      disabled={u.id === user.id}
                      onChange={(e) => changeRole(u.id, e.target.value)}
                      className="rounded-lg border border-white/15 bg-neutral-900 px-2 py-1.5 text-sm capitalize text-brand-white outline-none focus:border-brand-yellow disabled:opacity-50"
                    >
                      {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setResetting(u)}
                        className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold text-brand-white hover:bg-white/5"
                      >
                        Reset PW
                      </button>
                      {u.id !== user.id && (
                        <button
                          onClick={() => toggleActive(u)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            u.active === false
                              ? 'border border-status-approved/40 text-status-approved'
                              : 'border border-status-declined/40 text-status-declined'
                          }`}
                        >
                          {u.active === false ? 'Activate' : 'Deactivate'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {inviting && <InviteModal onClose={() => setInviting(false)} onDone={() => { setInviting(false); load() }} onError={setError} />}
      {resetting && <ResetPwModal target={resetting} onClose={() => setResetting(null)} onError={setError} />}
    </div>
  )
}

function ResetPwModal({ target, onClose, onError }) {
  const [password, setPassword] = useState(genPassword())
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function apply() {
    if (password.length < 8) return onError('Password must be at least 8 characters.')
    setBusy(true)
    onError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/api/pc/set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ userId: target.id, password }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(j.error || (res.status === 404
          ? 'This runs on the live site — open hubb-survey.vercel.app, not localhost.'
          : `Failed (${res.status}).`))
      }
      setDone(true)
    } catch (e) {
      onError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const inputCls = 'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-brand-white outline-none focus:border-brand-yellow'
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-neutral-900 p-6" onClick={(e) => e.stopPropagation()}>
        {done ? (
          <>
            <h2 className="mb-2 text-lg font-bold text-brand-white">Password reset ✓</h2>
            <p className="text-sm text-white/60">Give {target.full_name} these details:</p>
            <div className="mt-4 space-y-2 rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
              <div><span className="text-white/40">Email:</span> <span className="font-semibold text-brand-white">{target.email}</span></div>
              <div><span className="text-white/40">Password:</span> <span className="font-mono font-semibold text-brand-yellow">{password}</span></div>
            </div>
            <button onClick={onClose} className="mt-6 w-full rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black">Done</button>
          </>
        ) : (
          <>
            <h2 className="mb-1 text-lg font-bold text-brand-white">Reset password</h2>
            <p className="mb-4 text-sm text-white/60">for {target.full_name} ({target.email})</p>
            <div className="flex gap-2">
              <input value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} font-mono`} />
              <button type="button" onClick={() => setPassword(genPassword())} className="shrink-0 rounded-xl border border-white/20 px-3 text-xs font-semibold text-brand-white">New</button>
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={onClose} disabled={busy} className="flex-1 rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white disabled:opacity-50">Cancel</button>
              <button onClick={apply} disabled={busy} className="flex-1 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-60">
                {busy ? 'Setting…' : 'Set password'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function genPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  let p = ''
  const arr = new Uint32Array(10)
  crypto.getRandomValues(arr)
  for (let i = 0; i < 10; i++) p += chars[arr[i] % chars.length]
  return p + '!'
}

function InviteModal({ onClose, onDone, onError }) {
  const [form, setForm] = useState({ email: '', full_name: '', role: 'surveyor', password: genPassword() })
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState(null)
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function create() {
    if (!form.email || !form.full_name || form.password.length < 8) {
      return onError('Name, email and a password (8+ chars) are required.')
    }
    setBusy(true)
    onError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/api/pc/invite-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify(form),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(
          j.error ||
            (res.status === 404
              ? 'Add-users runs on the live site — open hubb-survey.vercel.app, not localhost.'
              : `Failed (${res.status}).`)
        )
      }
      setCreated({ email: form.email, password: form.password })
    } catch (e) {
      onError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const inputCls = 'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-brand-white outline-none focus:border-brand-yellow'

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-neutral-900 p-6" onClick={(e) => e.stopPropagation()}>
        {created ? (
          <>
            <h2 className="mb-2 text-lg font-bold text-brand-white">User created ✓</h2>
            <p className="text-sm text-white/60">Share these login details — they can change the password later via “Forgot your password?”.</p>
            <div className="mt-4 space-y-2 rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
              <div><span className="text-white/40">Email:</span> <span className="font-semibold text-brand-white">{created.email}</span></div>
              <div><span className="text-white/40">Password:</span> <span className="font-mono font-semibold text-brand-yellow">{created.password}</span></div>
            </div>
            <button onClick={onDone} className="mt-6 w-full rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black">Done</button>
          </>
        ) : (
          <>
            <h2 className="mb-4 text-lg font-bold text-brand-white">Add user</h2>
            <div className="space-y-3">
              <input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder="Full name" className={inputCls} />
              <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="Email" className={inputCls} />
              <select value={form.role} onChange={(e) => set('role', e.target.value)} className={`${inputCls} capitalize`}>
                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <div className="flex gap-2">
                <input value={form.password} onChange={(e) => set('password', e.target.value)} placeholder="Password" className={`${inputCls} font-mono`} />
                <button type="button" onClick={() => set('password', genPassword())} className="shrink-0 rounded-xl border border-white/20 px-3 text-xs font-semibold text-brand-white">New</button>
              </div>
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={onClose} disabled={busy} className="flex-1 rounded-xl border border-white/20 py-3 text-sm font-semibold text-brand-white disabled:opacity-50">Cancel</button>
              <button onClick={create} disabled={busy} className="flex-1 rounded-xl bg-brand-yellow py-3 text-sm font-bold text-brand-black disabled:opacity-60">
                {busy ? 'Creating…' : 'Create user'}
              </button>
            </div>
            <p className="mt-3 text-xs text-white/40">Creates the account with this password. Share it with them — they can change it later.</p>
          </>
        )}
      </div>
    </div>
  )
}
