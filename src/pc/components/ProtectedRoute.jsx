import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import Spinner from './Spinner'

const homeFor = (role) => (role === 'surveyor' ? '/pc/surveyor' : role === 'engineer' ? '/field' : role ? '/office/surveys' : '/')

// Same contract as the old app's guard, but roles come from the Property
// Care membership. Someone with no Property Care role is sent back to the
// group app's own home.
export default function ProtectedRoute({ allow, children }) {
  const { user, role, loading } = useAuth()
  if (loading) return <div className="flex min-h-full items-center justify-center bg-brand-black"><Spinner light /></div>
  if (!user) return <Navigate to="/login" replace />
  if (!role) return <Navigate to="/" replace />
  if (allow && !allow.includes(role)) return <Navigate to={homeFor(role)} replace />
  return children
}

export function RoleHome() {
  const { user, role, loading } = useAuth()
  if (loading) return <div className="flex min-h-full items-center justify-center bg-brand-black"><Spinner light /></div>
  if (!user) return <Navigate to="/login" replace />
  return <Navigate to={homeFor(role)} replace />
}
