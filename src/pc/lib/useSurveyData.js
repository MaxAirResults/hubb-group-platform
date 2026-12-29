import { queueOp, isNetworkError } from './pricelist'
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { useAuth } from '../context/AuthContext'

// Loads the job + its survey_data row (creating the row on first open) and
// provides debounced autosave. `patch` writes survey_data fields; `patchJob`
// writes survey_jobs fields (property type/age/tenure, status). Both update
// the shared save indicator state.
export function useSurveyData(jobId) {
  const { user } = useAuth()
  const [job, setJob] = useState(null)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveState, setSaveState] = useState('idle') // idle | saving | saved | error

  const pendingSurvey = useRef({})
  const pendingJob = useRef({})
  const timer = useRef(null)
  const savedTimer = useRef(null)
  const loadedFor = useRef(null)

  // Initial load (+ create survey_data row if missing). Loads ONCE per job —
  // we must NOT reload/remount on auth-token refreshes (iOS fires those when
  // returning from the camera/gallery), or the surveyor gets kicked out of the
  // room he's editing mid-photo. Photos autosave separately, so nothing is lost.
  useEffect(() => {
    if (!user) return
    if (loadedFor.current === jobId) return // already loaded this job — ignore refreshes
    let active = true
    ;(async () => {
      setLoading(true)
      const { data: jobRow, error: jobErr } = await supabase
        .from('survey_jobs')
        .select('*')
        .eq('id', jobId)
        .single()
      if (jobErr) {
        if (active) {
          setError(jobErr.message)
          setLoading(false)
        }
        return
      }

      let { data: surveyRow } = await supabase
        .from('survey_data')
        .select('*')
        .eq('job_id', jobId)
        .maybeSingle()

      if (!surveyRow) {
        const { data: created, error: insErr } = await supabase
          .from('survey_data')
          .insert({ job_id: jobId, surveyor_id: user.id })
          .select()
          .single()
        if (insErr) {
          if (active) {
            setError(insErr.message)
            setLoading(false)
          }
          return
        }
        surveyRow = created
      }

      if (!active) return
      loadedFor.current = jobId
      setJob(jobRow)
      setData(surveyRow)
      setLoading(false)
    })()
    return () => {
      active = false
    }
  }, [jobId, user])

  const flush = useCallback(async () => {
    const surveyPatch = pendingSurvey.current
    const jobPatch = pendingJob.current
    pendingSurvey.current = {}
    pendingJob.current = {}
    if (
      Object.keys(surveyPatch).length === 0 &&
      Object.keys(jobPatch).length === 0
    )
      return

    setSaveState('saving')
    try {
      if (Object.keys(surveyPatch).length) {
        const { error } = await supabase
          .from('survey_data')
          .update(surveyPatch)
          .eq('job_id', jobId)
        if (error) throw error
      }
      if (Object.keys(jobPatch).length) {
        const { error } = await supabase
          .from('survey_jobs')
          .update({ ...jobPatch, updated_at: new Date().toISOString() })
          .eq('id', jobId)
        if (error) throw error
      }
      setSaveState('saved')
      clearTimeout(savedTimer.current)
      savedTimer.current = setTimeout(() => setSaveState('idle'), 2000)
    } catch (e) {
      if (isNetworkError(e)) {
        // No signal: keep the changes on the phone and send them when it comes back.
        if (Object.keys(surveyPatch).length) queueOp({ op: 'update', table: 'survey_data', col: 'job_id', val: jobId, row: surveyPatch })
        if (Object.keys(jobPatch).length) queueOp({ op: 'update', table: 'survey_jobs', col: 'id', val: jobId, row: { ...jobPatch, updated_at: new Date().toISOString() } })
        setSaveState('queued')
      } else {
        console.error('Autosave failed:', e.message)
        setSaveState('error')
      }
    }
  }, [jobId])

  const schedule = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 700)
  }, [flush])

  // Mark the job in progress the first time the surveyor edits anything, and
  // stamp the actual survey start time (once) so the report shows when Terry
  // really surveyed — not the booked slot.
  const markStarted = useCallback(() => {
    setJob((prev) => {
      if (prev && prev.status === 'booked') {
        pendingJob.current.status = 'in_progress'
        return { ...prev, status: 'in_progress' }
      }
      return prev
    })
    setData((prev) => {
      if (prev && !prev.started_at) {
        const now = new Date().toISOString()
        pendingSurvey.current = { ...pendingSurvey.current, started_at: now }
        return { ...prev, started_at: now }
      }
      return prev
    })
  }, [])

  const patch = useCallback(
    (fields) => {
      markStarted()
      setData((prev) => ({ ...prev, ...fields }))
      pendingSurvey.current = { ...pendingSurvey.current, ...fields }
      schedule()
    },
    [markStarted, schedule]
  )

  const patchJob = useCallback(
    (fields) => {
      markStarted()
      setJob((prev) => ({ ...prev, ...fields }))
      pendingJob.current = { ...pendingJob.current, ...fields }
      schedule()
    },
    [markStarted, schedule]
  )

  // Flush any pending writes immediately (e.g. before navigating away).
  const flushNow = useCallback(async () => {
    clearTimeout(timer.current)
    await flush()
  }, [flush])

  useEffect(() => {
    return () => {
      clearTimeout(timer.current)
      clearTimeout(savedTimer.current)
    }
  }, [])

  return {
    job,
    data,
    loading,
    error,
    saveState,
    patch,
    patchJob,
    flushNow,
  }
}
