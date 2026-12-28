-- ════════════════════════════════════════════════════════════════
-- Migration 08 — let the office re-open a locked survey for editing.
-- When the office clicks "Edit survey", this flag is set true, which makes
-- the survey editable again (for the office AND the surveyor) regardless of
-- how far along the job's status is.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

alter table survey_jobs
  add column if not exists survey_unlocked boolean not null default false;
