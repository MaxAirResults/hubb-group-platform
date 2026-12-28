import { useOutletContext, useNavigate } from 'react-router-dom'
import { formatGBP } from '../../lib/money'
import { SparkIcon } from '../../components/icons'

function startOfMonth() {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 1)
}
function startOfWeek() {
  const d = new Date()
  const day = (d.getDay() + 6) % 7 // Monday = 0
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day)
  return monday
}
const after = (ts, date) => ts && new Date(ts) >= date

const ACTION_LABEL = {
  survey_complete: 'Survey completed',
  quote_submitted: 'Quote submitted for approval',
  quote_approved: 'Quote approved',
  quote_rejected: 'Quote rejected',
  quote_sent: 'Quote sent to customer',
  job_created: 'New job booked',
}

export default function Dashboard() {
  const { jobs, quotesByJob, profilesById, audit, surveyData, brainQueue = [] } = useOutletContext()
  const navigate = useNavigate()
  const actionCount = brainQueue.length
  const monthStart = startOfMonth()
  const weekStart = startOfWeek()
  const quotes = Object.values(quotesByJob)

  const bookedThisMonth = jobs.filter((j) => after(j.created_at, monthStart)).length
  const surveysThisWeek = surveyData.filter((s) => after(s.completed_at, weekStart)).length
  const pending = jobs.filter((j) => j.status === 'quote_pending_approval').length
  const awaiting = jobs.filter((j) => j.status === 'quote_sent').length

  const acceptedThisMonth = quotes.filter(
    (q) => q.customer_response === 'accepted' && after(q.customer_responded_at, monthStart)
  )
  const acceptedValue = acceptedThisMonth.reduce(
    (sum, q) => sum + (Number(q.total_inc_vat) || 0),
    0
  )

  const sentEver = jobs.filter((j) =>
    ['quote_sent', 'accepted', 'declined'].includes(j.status)
  ).length
  const acceptedEver = jobs.filter((j) => j.status === 'accepted').length
  const conversion = sentEver ? Math.round((acceptedEver / sentEver) * 100) : 0

  const cards = [
    { label: 'Jobs booked this month', value: bookedThisMonth },
    { label: 'Surveys completed this week', value: surveysThisWeek },
    { label: 'Quotes pending approval', value: pending, accent: pending > 0 },
    { label: 'Quotes awaiting response', value: awaiting },
    { label: 'Quotes accepted this month', value: acceptedThisMonth.length },
    { label: 'Accepted value this month', value: formatGBP(acceptedValue) },
    { label: 'Conversion rate', value: `${conversion}%` },
  ]

  return (
    <div className="p-6 lg:p-8">
      <h1 className="mb-6 text-2xl font-extrabold text-brand-white">Dashboard</h1>

      {actionCount > 0 && (
        <button
          onClick={() => navigate('/office/surveys/queue')}
          className="mb-6 flex w-full items-center justify-between gap-4 rounded-xl border border-brand-yellow/40 bg-brand-yellow/10 p-5 text-left transition hover:bg-brand-yellow/15"
        >
          <div className="flex items-center gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-yellow text-brand-black">
              <SparkIcon />
            </span>
            <div>
              <p className="text-base font-bold text-brand-white">
                {actionCount} {actionCount === 1 ? 'job needs' : 'jobs need'} a next step
              </p>
              <p className="text-sm text-white/60">Draft and send from the Action Queue.</p>
            </div>
          </div>
          <span className="shrink-0 rounded-lg bg-brand-yellow px-3 py-2 text-sm font-bold text-brand-black">Open queue →</span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {cards.map((c) => (
          <div
            key={c.label}
            className={`rounded-xl border p-5 ${
              c.accent
                ? 'border-status-pending/50 bg-status-pending/10'
                : 'border-white/10 bg-white/5'
            }`}
          >
            <p className="text-sm font-medium text-white/50">{c.label}</p>
            <p
              className={`mt-2 text-3xl font-extrabold ${
                c.accent ? 'text-status-pending' : 'text-brand-white'
              }`}
            >
              {c.value}
            </p>
          </div>
        ))}
      </div>

      <h2 className="mb-3 mt-10 text-lg font-bold text-brand-white">Recent activity</h2>
      <div className="overflow-hidden rounded-xl border border-white/10 bg-white/5">
        {audit.length === 0 ? (
          <p className="p-5 text-sm text-white/50">No activity yet.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {audit.map((a) => {
              const job = jobs.find((j) => j.id === a.job_id)
              const who = profilesById[a.user_id]?.full_name || 'Someone'
              return (
                <li key={a.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-brand-white">
                      {ACTION_LABEL[a.action] || a.action}
                      {job && (
                        <span className="font-normal text-white/50">
                          {' '}
                          — {job.customer_name}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-white/40">{who}</p>
                  </div>
                  <time className="shrink-0 text-xs text-white/40">
                    {new Date(a.created_at).toLocaleString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
