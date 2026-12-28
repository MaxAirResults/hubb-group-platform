-- ════════════════════════════════════════════════════════════════
-- Migration 01 — extra survey_data columns the multi-step form needs.
-- The original schema didn't have homes for: overall property condition,
-- previous-treatment history, urgency, and a resume-from-step marker.
-- Idempotent: safe to run more than once.
--   SQL Editor → paste → Run
-- ════════════════════════════════════════════════════════════════

alter table survey_data
  add column if not exists overall_condition text,          -- good / fair / poor
  add column if not exists previous_treatment boolean,       -- has property been treated before?
  add column if not exists previous_treatment_detail text,   -- when + what
  add column if not exists urgency text,                     -- non_urgent / within_3_months / urgent / immediate
  add column if not exists last_step int default 1;          -- resume the form where the surveyor left off
