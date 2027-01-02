import { useNavigate, Link } from 'react-router-dom'
import { useStore } from '../../data/store'
import { jobsIn, payRows, heldPayItems } from '../../data/queries'
import { useAuth } from '../../context/AuthContext'
import { useDivision } from '../../context/DivisionContext'
import { todayISO, monthStart, monthEnd, fmtMonth, fmtLong, payCutoff, payRunDate } from '../../lib/dates'
import { formatGBP } from '../../lib/money'
import { Card, Button, Pill } from '../../components/ui'
import { isWorks } from '../../lib/status'
import PushCard from '../../components/PushCard'

export default function Profile() {
  const s = useStore()
  const { profile, signOut } = useAuth()
  const { division, role } = useDivision()
  const navigate = useNavigate()
  const mine = jobsIn(s, division.id).filter((j) => j.assigned_to === profile.id)
  const month = monthStart(todayISO())
  const week = payRows(s, division.id, month, monthEnd(month)).find((r) => r.profile_id === profile.id)
  const held = heldPayItems(s, division.id).filter((p) => p.profile_id === profile.id)
  const heldTotal = held.reduce((t, p) => t + p.total, 0)

  return (
    <>
      <div className="mb-6 flex flex-col items-center">
        <span className="accent-bg mb-3 flex h-16 w-16 items-center justify-center rounded-full text-xl font-extrabold text-black">{profile.full_name.charAt(0)}</span>
        <p className="text-lg font-extrabold text-white">{profile.full_name}</p>
        <p className="text-sm capitalize text-white/45">{role} · {division.name}</p>
      </div>

      <PushCard />
      {/* Property Care crew are on a day rate paid on their own dates, so no pay-run card for them. */}
      {!isWorks(division.slug) && (
      <Card className="mb-3 p-4">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">{fmtMonth(month)} · paid {fmtLong(payRunDate(month))}</p>
          {week && <Pill tone={week.status === 'paid' ? 'green' : week.status === 'approved' ? 'accent' : 'grey'}>{week.status}</Pill>}
        </div>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div><p className="accent text-2xl font-extrabold tabular">{week?.total != null ? formatGBP(week.total) : '£0'}</p><p className="text-[11px] text-white/40">pay</p></div>
          <div><p className="text-2xl font-extrabold tabular text-white">{week?.hours ?? 0}</p><p className="text-[11px] text-white/40">hours on site</p></div>
          <div><p className="text-2xl font-extrabold tabular text-white">{week?.items.length ?? 0}</p><p className="text-[11px] text-white/40">days on site</p></div>
        </div>
        <p className="mt-3 text-[11px] text-white/40">Reports in by {fmtLong(payCutoff(month))} to be paid on {fmtLong(payRunDate(month))}. A job pays once the customer has paid for it.</p>
        {week?.items?.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-white/10 pt-3">
            {week.items.map((p) => {
              const j = s.jobs.find((x) => x.id === p.job_id)
              return (
                <li key={p.id} className="flex items-baseline justify-between text-xs">
                  <span className="min-w-0 truncate text-white/60">{j?.customer_name} <span className="text-white/30">· {p.hours} hr{p.gas ? ' · gas' : ''}{p.materials ? ' · materials' : ''}</span></span>
                  <span className="shrink-0 font-semibold tabular text-white/85">{formatGBP(p.total)}</span>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
      )}

      {held.length > 0 && (
        <Card className="mb-3 p-4">
          <div className="flex items-baseline justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Waiting on customers to pay</p>
            <p className="text-base font-extrabold tabular text-white/70">{formatGBP(heldTotal)}</p>
          </div>
          <ul className="mt-2 space-y-1">
            {held.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between text-xs">
                <span className="min-w-0 truncate text-white/60">{p.job?.customer_name} <span className="text-white/30">· {p.invoice ? `invoiced ${p.invoice.number}` : 'invoiced at the end of the job'}</span></span>
                <span className="shrink-0 tabular text-white/60">{formatGBP(p.total)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {(() => {
        const latest = (s.timesheets || []).filter((t) => t.profile_id === profile.id).sort((a, b) => b.month.localeCompare(a.month))[0]
        const waiting = (s.timesheets || []).filter((t) => t.profile_id === profile.id && ['published', 'sent'].includes(t.status)).length
        return (
          <Link to="/field/timesheets" className="mb-3 block">
            <Card className={`flex items-center justify-between p-4 ${waiting ? 'border-amber-500/30' : ''}`}>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Timesheets</p>
                <p className="mt-0.5 text-sm text-white/75">{waiting ? `${waiting} to check` : latest ? `${fmtMonth(latest.month)} ${latest.status}` : 'None yet'}</p>
              </div>
              <span className="text-white/40">→</span>
            </Card>
          </Link>
        )
      })()}
      <div className="mb-3 grid grid-cols-2 gap-3">
        <Card className="p-4 text-center"><p className="text-2xl font-extrabold tabular text-white">{mine.length}</p><p className="text-xs text-white/40">Jobs assigned</p></Card>
        <Card className="p-4 text-center"><p className="text-2xl font-extrabold tabular text-white">{s.reports.filter((r) => r.by === profile.id).length}</p><p className="text-xs text-white/40">Reports filed</p></Card>
      </div>

      <Card className="mb-5 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Contact</p>
        <p className="mt-1 text-sm text-white/75">{profile.email}</p>
        <p className="text-sm text-white/75">{profile.phone}</p>
      </Card>
      <Button variant="ghost" className="w-full" onClick={() => { signOut(); navigate('/login') }}>Sign out</Button>
    </>
  )
}
