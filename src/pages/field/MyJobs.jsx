import { useStore } from '../../data/store'
import { jobsIn } from '../../data/queries'
import { useAuth } from '../../context/AuthContext'
import { useDivision } from '../../context/DivisionContext'
import FieldJobCard from '../../components/FieldJobCard'
import { Card, Empty } from '../../components/ui'

export default function MyJobs() {
  const s = useStore()
  const { profile } = useAuth()
  const { division } = useDivision()
  const mine = s.jobs.filter((j) => j.assigned_to === profile.id || j.helper_id === profile.id)
    .sort((a, b) => (b.scheduled_date || '').localeCompare(a.scheduled_date || ''))
  return (
    <>
      <h1 className="text-xl font-extrabold text-white">My jobs</h1>
      <p className="mb-5 text-sm text-white/45">{mine.length} in {division.name}</p>
      <div className="space-y-3">
        {mine.length ? mine.map((j) => <FieldJobCard key={j.id} job={j} />) : <Card><Empty>Nothing assigned to you.</Empty></Card>}
      </div>
    </>
  )
}
