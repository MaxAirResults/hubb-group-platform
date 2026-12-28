import { useStore } from '../../data/store'
import { jobsIn, divisionById, jobOnDay } from '../../data/queries'
import { useAuth } from '../../context/AuthContext'
import { useDivision } from '../../context/DivisionContext'
import { isFieldActive } from '../../lib/status'
import { todayISO } from '../../lib/dates'
import FieldJobCard from '../../components/FieldJobCard'
import { Card, Empty } from '../../components/ui'

export default function Today() {
  const s = useStore()
  const { profile } = useAuth()
  const { division } = useDivision()
  const mine = s.jobs.filter((j) => (j.assigned_to === profile.id || j.helper_id === profile.id) && isFieldActive(divisionById(s, j.division_id)?.slug, j.status))
  const today = mine.filter((j) => jobOnDay(j, todayISO())).sort((a, b) => (a.scheduled_time || '').localeCompare(b.scheduled_time || ''))
  const later = mine.filter((j) => !jobOnDay(j, todayISO()))
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening'

  return (
    <>
      <h1 className="text-xl font-extrabold text-white">{greet}, {profile.full_name.split(' ')[0]}</h1>
      <p className="mb-5 text-sm text-white/45">{today.length ? `${today.length} on today` : 'Nothing booked for today'}</p>
      {today.length > 0 && <Section title="Today" jobs={today} />}
      {later.length > 0 && <Section title="Coming up / still open" jobs={later} />}
      {!mine.length && <Card><Empty>Nothing assigned to you.</Empty></Card>}
    </>
  )
}

function Section({ title, jobs }) {
  return (
    <div className="mb-6 space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">{title}</p>
      {jobs.map((j) => <FieldJobCard key={j.id} job={j} />)}
    </div>
  )
}
