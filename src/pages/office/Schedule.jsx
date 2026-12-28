import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../../data/store'
import { jobsIn, fieldStaffIn, divisionById, jobOnDay } from '../../data/queries'
import { isOpen } from '../../lib/status'
import { useDivision } from '../../context/DivisionContext'
import { todayISO, addDays, fmtDate } from '../../lib/dates'
import { Card, PageHeader, Empty } from '../../components/ui'

const DAYS = 5

// The dispatch board: who is where, over the next few days. Leak work is
// mostly same-day, so this is the screen the office lives on.
export default function Schedule() {
  const s = useStore()
  const { division, isAll, divisionId } = useDivision()
  const scope = isAll ? null : divisionId
  // cancelled / finished jobs come off the grid
  const jobs = jobsIn(s, scope).filter((j) => isOpen(divisionById(s, j.division_id)?.slug, j.status))
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDays(todayISO(), i)), [])

  // One row per person (someone in two divisions appears once in group view).
  const people = Array.from(new Map(fieldStaffIn(s, scope).map((m) => [m.profile_id, m])).values())

  return (
    <>
      <PageHeader title="Schedule" subtitle={`Next ${DAYS} days${isAll ? ', every division' : ` · ${division.name}`}`} />
      <Card className="overflow-x-auto">
        {people.length ? (
          <table className="w-full min-w-[760px] border-collapse">
            <thead>
              <tr>
                <th className="w-40 border-b border-white/10 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-white/35">
                  {isAll ? 'Field team' : division.settings.field_label}
                </th>
                {days.map((d) => (
                  <th key={d} className={`border-b border-l border-white/10 px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider ${d === todayISO() ? 'accent' : 'text-white/35'}`}>
                    {fmtDate(d, { weekday: 'short' })} <span className="opacity-70">{fmtDate(d)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {jobs.some((j) => !j.assigned_to && j.scheduled_date) && (
                <tr>
                  <td className="border-b border-white/5 px-4 py-3 align-top">
                    <p className="text-sm font-semibold text-amber-300">Unassigned</p>
                    <p className="text-[11px] text-white/35">needs an engineer</p>
                  </td>
                  {days.map((d) => (
                    <td key={d} className="border-b border-l border-white/5 p-2 align-top">
                      <div className="space-y-1.5">
                        {jobs.filter((j) => !j.assigned_to && jobOnDay(j, d)).sort((a, b) => (a.scheduled_time || '').localeCompare(b.scheduled_time || '')).map((j) => (
                          <Link key={j.id} to={`/office/job/${j.id}`} className="block rounded-lg border border-dashed border-amber-300/50 bg-amber-300/10 p-2 transition hover:brightness-125">
                            <p className="text-[11px] font-bold text-amber-300">{j.scheduled_time || 'time TBC'}</p>
                            <p className="truncate text-[11px] font-semibold text-white">{j.customer_name}</p>
                            <p className="truncate text-[10px] text-white/45">{j.postcode} · assign</p>
                          </Link>
                        ))}
                      </div>
                    </td>
                  ))}
                </tr>
              )}
              {people.map((m) => (
                <tr key={m.profile_id}>
                  <td className="border-b border-white/5 px-4 py-3 align-top">
                    <Link to={`/office/person/${m.profile_id}`} className="text-sm font-semibold text-white hover:underline">{m.person.full_name}</Link>
                    <p className="text-[11px] capitalize text-white/35">{m.role}</p>
                  </td>
                  {days.map((d) => {
                    const mine = jobs.filter((j) => (j.assigned_to === m.profile_id || j.helper_id === m.profile_id) && jobOnDay(j, d))
                      .sort((a, b) => (a.scheduled_time || '').localeCompare(b.scheduled_time || ''))
                    return (
                      <td key={d} className="border-b border-l border-white/5 p-2 align-top">
                        <div className="space-y-1.5">
                          {mine.map((j) => {
                            const dv = divisionById(s, j.division_id)
                            return (
                              <Link key={j.id} to={`/office/job/${j.id}`}
                                className="block rounded-lg border p-2 transition hover:brightness-125"
                                style={{ borderColor: `${dv.accent}55`, backgroundColor: `${dv.accent}1f` }}>
                                <p className="text-[11px] font-bold" style={{ color: dv.accent }}>{j.scheduled_time || 'time TBC'}</p>
                                <p className="truncate text-[11px] font-semibold text-white">{j.customer_name}</p>
                                <p className="truncate text-[10px] text-white/45">{j.postcode}</p>
                              </Link>
                            )
                          })}
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No field staff in this division yet.</Empty>}
      </Card>
    </>
  )
}
