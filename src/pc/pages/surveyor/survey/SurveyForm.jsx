import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useSurveyData } from '../../../lib/useSurveyData'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import Spinner from '../../../components/Spinner'
import Step1Property from './Step1Property'
import Step2DampType from './Step2DampType'
import Step3Rooms from './Step3Rooms'
import Step4Externals from './Step4Externals'
import Step5Findings from './Step5Findings'
import Step6Recommendations from './Step6Recommendations'
import StepGuaranteeExclusions from './StepGuaranteeExclusions'
import Step7SignOff from './Step7SignOff'

const STEPS = [
  { n: 1, title: 'Property Overview' },
  { n: 2, title: 'Damp Type' },
  { n: 3, title: 'Room Readings' },
  { n: 4, title: 'Externals' },
  { n: 5, title: 'Findings' },
  { n: 6, title: 'Works Required' },
  { n: 7, title: 'Guarantee Exclusions' },
  { n: 8, title: 'Sign Off' },
]
const TOTAL = STEPS.length

export default function SurveyForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user, role } = useAuth()
  const isStaff = ['admin', 'owner', 'manager'].includes(role)
  const { job, data, loading, error, saveState, patch, patchJob, flushNow } =
    useSurveyData(id)

  const [step, setStep] = useState(1)
  const [resumed, setResumed] = useState(false)
  const [exclusionsError, setExclusionsError] = useState(false)
  const [stepError, setStepError] = useState([])

  // Where to return to when closing — office users came from the admin page.
  const backPath = isStaff ? `/office/surveys/job/${id}` : `/pc/surveyor/job/${id}`

  // Editable right up until the quote is submitted for approval. Locked
  // (read-only) once it's under review or beyond — UNLESS the office has
  // re-opened it for editing (survey_unlocked), which frees it up again.
  const locked =
    !!job &&
    !['booked', 'in_progress', 'survey_complete', 'quote_rejected'].includes(job.status) &&
    !job.survey_unlocked
  // Resume where they left off only while the survey is still being done;
  // once it's been completed, re-open from the top for review/editing.
  const stillInProgress = !!job && ['booked', 'in_progress'].includes(job.status)

  useEffect(() => {
    if (data && job && !resumed) {
      setStep(stillInProgress ? Math.min(Math.max(data.last_step || 1, 1), TOTAL) : 1)
      setResumed(true)
    }
  }, [data, job, stillInProgress, resumed])

  // Required fields per step — the surveyor can't move forward until the
  // current page is complete. Kept to the genuinely essential fields.
  function missingFor(n) {
    const miss = []
    if (n === 1 && !job?.property_type) miss.push('Property type')
    if (n === 2 && !((data?.damp_type || []).length)) miss.push('Damp type')
    if (n === 3 && !((data?.room_readings || []).length)) miss.push('At least one room reading')
    if (n === 5) {
      if (!data?.primary_cause?.trim()) miss.push('Primary cause')
      if (!data?.summary_findings?.trim()) miss.push('Summary for customer')
      if (!data?.severity) miss.push('Severity')
    }
    if (n === 6 && !((data?.recommendations || []).some((r) => (r.work_item || '').trim())))
      miss.push('At least one work item')
    return miss
  }

  function goTo(n) {
    // Gate only forward movement; Back is always allowed. Office (locked) edits skip gating.
    if (n > step && !locked) {
      const miss = missingFor(step)
      if (miss.length) { setStepError(miss); return }
    }
    setStepError([])
    const next = Math.min(Math.max(n, 1), TOTAL)
    setStep(next)
    if (!locked) patch({ last_step: next })
  }

  async function close() {
    await flushNow()
    navigate(backPath)
  }

  // Mark the survey complete: lock data, flip status, log it, return to job.
  async function complete() {
    // Guarantee exclusions are a required part of the survey — block if untouched.
    if (!data.guarantee_exclusions_completed_at) {
      setExclusionsError(true)
      setStep(7)
      return
    }
    patch({ completed_at: new Date().toISOString() })
    patchJob({ status: 'survey_complete', ...(!job?.pipeline_stage || job.pipeline_stage === 'booked' ? { pipeline_stage: 'surveyed' } : {}) })
    await flushNow()
    await supabase.from('audit_log').insert({
      job_id: id,
      user_id: user.id,
      action: 'survey_complete',
      detail: isStaff ? 'Survey saved by office' : 'Survey marked complete by surveyor',
    })
    navigate(backPath)
  }

  if (loading) {
    return (
      <div className="flex min-h-full items-center justify-center bg-neutral-950">
        <Spinner light />
      </div>
    )
  }
  if (error || !job || !data) {
    return (
      <div className="mx-auto max-w-md px-5 pt-10">
        <p className="rounded-xl border border-status-declined/30 bg-status-declined/10 p-5 text-center text-sm text-status-declined">
          {error || 'Could not load survey.'}
        </p>
        <button
          onClick={() => navigate(backPath)}
          className="mt-4 w-full text-center text-sm font-semibold text-brand-yellow"
        >
          ← Back to job
        </button>
      </div>
    )
  }

  const current = STEPS[step - 1]

  return (
    <div className="flex min-h-full flex-col bg-neutral-950">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-white/10 bg-brand-black/95 px-4 pb-3 pt-4 backdrop-blur" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1rem)' }}>
        <div className="mx-auto flex max-w-md items-center justify-between">
          <button
            onClick={close}
            className="text-sm font-semibold text-brand-yellow"
          >
            ✕ Close
          </button>
          <SaveIndicator state={saveState} />
        </div>

        <div className="mx-auto mt-3 max-w-md">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/40">
              Step {step} of {TOTAL}
            </p>
            <p className="text-xs text-white/40">{job.customer_name}</p>
          </div>
          <h1 className="mt-0.5 text-xl font-extrabold text-brand-white">
            {current.title}
          </h1>
          {/* progress bar */}
          <div className="mt-2 flex gap-1">
            {STEPS.map((s) => (
              <div
                key={s.n}
                className={`h-1.5 flex-1 rounded-full ${
                  s.n <= step ? 'bg-brand-yellow' : 'bg-white/15'
                }`}
              />
            ))}
          </div>
        </div>
      </header>

      {/* Step content */}
      <main className="flex-1 overflow-y-auto px-5 py-6">
        <div className="mx-auto max-w-md">
          {locked && (
            <div className="mb-4 rounded-xl border border-status-complete/40 bg-status-complete/10 px-4 py-3 text-sm font-medium text-status-complete">
              Survey completed — read only.
            </div>
          )}
          <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
            {step === 1 && (
              <Step1Property job={job} data={data} patch={patch} patchJob={patchJob} />
            )}
            {step === 2 && <Step2DampType data={data} patch={patch} />}
            {step === 3 && <Step3Rooms job={job} data={data} patch={patch} />}
            {step === 4 && <Step4Externals job={job} data={data} patch={patch} />}
            {step === 5 && <Step5Findings data={data} patch={patch} />}
            {step === 6 && <Step6Recommendations data={data} patch={patch} />}
            {step === 7 && (
              <StepGuaranteeExclusions data={data} patch={patch} showError={exclusionsError} />
            )}
            {step === 8 && (
              <Step7SignOff data={data} patch={patch} onComplete={complete} job={job} />
            )}
          </fieldset>
        </div>
      </main>

      {/* Footer nav */}
      <footer className="sticky bottom-0 border-t border-white/10 bg-brand-black px-5 py-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1rem)' }}>
        {stepError.length > 0 && (
          <div className="mx-auto mb-3 max-w-md rounded-xl border border-status-declined/40 bg-status-declined/10 px-4 py-2.5 text-sm text-status-declined">
            Please complete this page before continuing — missing: {stepError.join(', ')}.
          </div>
        )}
        <div className="mx-auto flex max-w-md gap-3">
          <button
            onClick={() => goTo(step - 1)}
            disabled={step === 1}
            className="rounded-xl border border-white/20 px-5 py-3 text-base font-semibold text-brand-white disabled:opacity-30"
          >
            Back
          </button>
          {step < TOTAL && (
            <button
              onClick={() => goTo(step + 1)}
              className="flex-1 rounded-xl bg-brand-yellow py-3 text-base font-bold text-brand-black active:brightness-95"
            >
              Next
            </button>
          )}
        </div>
      </footer>
    </div>
  )
}

function SaveIndicator({ state }) {
  const map = {
    saving: { text: 'Saving…', cls: 'text-white/50' },
    saved: { text: 'Saved ✓', cls: 'text-status-approved' },
    error: { text: 'Save failed', cls: 'text-status-declined' },
    idle: { text: 'All changes saved', cls: 'text-white/30' },
  }
  const { text, cls } = map[state] || map.idle
  return <span className={`text-xs font-medium ${cls}`}>{text}</span>
}
