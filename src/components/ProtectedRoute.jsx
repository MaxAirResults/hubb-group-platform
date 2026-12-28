import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useDivision } from '../context/DivisionContext'
import Spinner from './Spinner'

// Division-aware guard. `allow` is checked against the role you hold in the
// ACTIVE division - someone can be an engineer in Leak Detection and office
// staff in Property Care.
const Loading = () => <div className="flex min-h-full items-center justify-center bg-neutral-950"><Spinner /></div>

export default function ProtectedRoute({ allow, children }) {
  const { profile, loading } = useAuth()
  const { role, isField, division, isAll } = useDivision()

  if (loading) return <Loading />
  if (!profile) return <Navigate to="/login" replace />
  if (!division && !isAll) return <NoDivision />
  if (allow && role && !allow.includes(role)) return <Navigate to={isField ? '/field' : '/office'} replace />
  return children
}

export function RoleHome() {
  const { profile, loading } = useAuth()
  const { isField, role, division } = useDivision()
  if (loading) return <Loading />
  if (!profile) return <Navigate to="/login" replace />
  // Property Care surveyors work in the surveys section (the former survey app).
  if (role === 'surveyor' && division?.slug === 'property_care') return <Navigate to="/pc/surveyor" replace />
  return <Navigate to={isField ? '/field' : '/office'} replace />
}

function NoDivision() {
  return (
    <div className="flex min-h-full items-center justify-center px-6 text-center">
      <div>
        <p className="text-base font-bold text-white">No division yet</p>
        <p className="mt-1 text-sm text-white/45">You're signed in but not in a team. An admin adds you on the Team page.</p>
      </div>
    </div>
  )
}
