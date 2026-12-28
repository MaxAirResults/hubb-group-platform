import { useAuth } from '../../context/AuthContext'

function ManagerOnly({ title, note }) {
  const { role } = useAuth()
  if (!['admin', 'owner', 'manager'].includes(role)) {
    return (
      <div className="p-8">
        <h1 className="text-2xl font-extrabold text-brand-white">{title}</h1>
        <p className="mt-4 rounded-xl border border-white/10 bg-white/5 p-5 text-sm text-white/50">
          This section is available to managers only.
        </p>
      </div>
    )
  }
  return (
    <div className="p-8">
      <h1 className="text-2xl font-extrabold text-brand-white">{title}</h1>
      <p className="mt-4 rounded-xl border border-white/10 bg-white/5 p-5 text-sm text-white/50">
        {note}
      </p>
    </div>
  )
}

export function Settings() {
  return <ManagerOnly title="Settings" note="Platform settings are built in Step 20." />
}
