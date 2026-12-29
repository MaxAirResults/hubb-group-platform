import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import StatusBadge from '../../components/StatusBadge'
import Spinner from '../../components/Spinner'
import { PinIcon, ClockIcon } from '../../components/icons'

// Read-only job info (Section 1). The survey form, quote builder and
// documents sections are added in Steps 6–12.
export default function JobDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [job, setJob] = useState(null)
  const [quote, setQuote] = useState(null)
  const [quotes, setQuotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    ;(async () => {
      const { data, error } = await supabase
        .from('survey_jobs')
        .select('*')
        .eq('id', id)
        .single()
      if (!active) return
      if (error) setError(error.message)
      setJob(data)
      const { data: qs } = await supabase
        .from('quotes')
        .select('id, quote_number, total_inc_vat, rejection_reason, sent_to_customer_at, engine, status, customer_response')
        .eq('job_id', id)
        .order('created_at', { ascending: false })
      if (!active) return
      setQuote(qs?.[0] || null)
      setQuotes(qs || [])
      setLoading(false)
    })()
    return () => {
      active = false
    }
  }, [id])

  if (loading) {
    return (
      <div className="flex min-h-full items-center justify-center bg-neutral-950">
        <Spinner light />
      </div>
    )
  }

  if (error || !job) {
    return (
      <div className="mx-auto max-w-md px-5 pt-8">
        <BackBtn onClick={() => navigate(-1)} />
        <p className="mt-6 rounded-xl border border-status-declined/30 bg-status-declined/10 p-5 text-center text-sm text-status-declined">
          {error || 'Job not found.'}
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-md px-5 pt-6">
      <BackBtn onClick={() => navigate('/pc/surveyor')} />

      <div className="mt-4 flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-yellow">
            {job.job_number}
          </p>
          <h1 className="text-2xl font-extrabold text-brand-white">
            {job.customer_name}
          </h1>
        </div>
        <StatusBadge status={job.status} />
      </div>

      {/* Section 1 — Job info (read only) */}
      <section className="mt-5 space-y-4 rounded-xl border border-white/10 bg-white/5 p-5">
        <Field icon={<PinIcon />} label="Address">
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
              [job.property_address, job.property_postcode].filter(Boolean).join(', ')
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-brand-yellow underline underline-offset-2"
          >
            {job.property_address}, {job.property_postcode}
          </a>
          <span className="mt-1 block text-xs text-white/40">Tap for directions ↗</span>
        </Field>
        <Field label="Property type">{job.property_type || '—'}</Field>
        <Field label="Survey date">
          {job.survey_date
            ? new Date(job.survey_date).toLocaleDateString('en-GB', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })
            : '—'}
        </Field>
        {job.survey_time && (
          <Field icon={<ClockIcon />} label="Time">
            {job.survey_time}
          </Field>
        )}
        {job.customer_phone && (
          <Field label="Customer phone">{job.customer_phone}</Field>
        )}
        {job.notes && <Field label="Office notes">{job.notes}</Field>}
      </section>

      {/* Section 2/3 — status-driven actions */}
      <div className="mt-6">
        <ActionArea job={job} quotes={quotes} navigate={navigate} />
      </div>
    </div>
  )
}

const STATUS_NOTE = {
  quote_pending_approval: {
    cls: 'border-status-pending/40 bg-status-pending/10 text-status-pending',
    text: 'Quote submitted — awaiting office approval.',
  },
  quote_approved: {
    cls: 'border-status-approved/40 bg-status-approved/10 text-status-approved',
    text: 'Quote approved — the office will send it to the customer.',
  },
  quote_sent: {
    cls: 'border-status-sent/40 bg-status-sent/10 text-status-sent',
    text: 'Quote sent to the customer.',
  },
  accepted: {
    cls: 'border-status-accepted/40 bg-status-accepted/10 text-status-accepted',
    text: 'Customer accepted the quote 🎉',
  },
  declined: {
    cls: 'border-status-declined/40 bg-status-declined/10 text-status-declined',
    text: 'Customer declined the quote.',
  },
}

function ActionArea({ job, quotes = [], navigate }) {
  const go = (suffix) => () => navigate(`/pc/surveyor/job/${job.id}/${suffix}`)
  const mine = quotes.find((q) => q.engine === 'v2')
  const quoteBtn = job.status !== 'cancelled' && (
    <button onClick={go(`quote-v2/${mine ? mine.id : 'new'}`)} className="w-full rounded-xl bg-brand-yellow py-4 text-base font-bold text-brand-black active:brightness-95">
      {mine ? `Open quote ${mine.quote_number}${mine.status && mine.status !== 'draft' ? ` · ${mine.status.replace('_', ' ')}` : ''}` : 'Build a quote'}
    </button>
  )

  if (job.survey_type === 'free') {
    return (
      <div className="space-y-3">
        <button onClick={go('sheet')} className="w-full rounded-xl bg-brand-yellow py-4 text-base font-bold text-brand-black active:brightness-95">
          Survey sheet: findings, photos, sketch
        </button>
        {quoteBtn && <div className="[&>button]:bg-white/10 [&>button]:text-brand-white">{quoteBtn}</div>}
      </div>
    )
  }

  if (['booked', 'in_progress'].includes(job.status)) {
    return (
      <div className="space-y-3">
        <button
          onClick={go('survey')}
          className="w-full rounded-xl bg-brand-yellow py-4 text-base font-bold text-brand-black active:brightness-95"
        >
          {job.status === 'booked' ? 'Start Survey' : 'Continue Survey'}
        </button>
      </div>
    )
  }

  if (job.status === 'cancelled') {
    return (
      <p className="rounded-xl border border-white/10 bg-white/5 p-4 text-center text-sm text-white/50">
        This job has been cancelled.
      </p>
    )
  }

  // Surveyors no longer build quotes — they specify the works and the office
  // prices them. The survey stays editable until the office submits a quote.
  const editableSurvey = ['survey_complete', 'quote_rejected'].includes(job.status)
  const note = STATUS_NOTE[job.status]

  return (
    <div className="space-y-3">
      {job.status === 'survey_complete' && (
        <p className="rounded-xl border border-status-complete/40 bg-status-complete/10 p-4 text-center text-sm font-medium text-status-complete">
          Survey complete — sent to the office to quote.
        </p>
      )}

      {note && (
        <p className={`rounded-xl border p-4 text-center text-sm font-medium ${note.cls}`}>
          {note.text}
        </p>
      )}

      {quoteBtn}

      <button
        onClick={go('survey')}
        className="w-full rounded-xl border border-white/20 py-3 text-base font-semibold text-brand-white active:bg-white/10"
      >
        {editableSurvey ? 'Edit Survey' : 'View Survey'}
      </button>
    </div>
  )
}

function Field({ icon, label, children }) {
  return (
    <div>
      <p className="mb-0.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-white/40">
        {icon}
        {label}
      </p>
      <p className="text-base text-brand-white">{children}</p>
    </div>
  )
}

function BackBtn({ onClick }) {
  return (
    <button
      onClick={onClick}
      className="text-sm font-semibold text-brand-yellow hover:underline"
    >
      ← Back
    </button>
  )
}
