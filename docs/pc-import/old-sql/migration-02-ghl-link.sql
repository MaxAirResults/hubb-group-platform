-- ════════════════════════════════════════════════════════════════
-- Migration 02 — link survey jobs to their GoHighLevel records.
-- Lets the platform push quote numbers/status to the right GHL contact +
-- opportunity, and lets GHL auto-create jobs carrying the contact id.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

alter table survey_jobs
  add column if not exists ghl_contact_id text,       -- GHL contact this job belongs to
  add column if not exists ghl_opportunity_id text,   -- GHL opportunity for pipeline + value
  add column if not exists ghl_appointment_id text;   -- GHL calendar appointment (booking dedupe)

-- Helpful when the GHL webhook looks up an existing job by contact/appointment.
create index if not exists survey_jobs_ghl_contact_idx
  on survey_jobs (ghl_contact_id);
create index if not exists survey_jobs_ghl_appt_idx
  on survey_jobs (ghl_appointment_id);
