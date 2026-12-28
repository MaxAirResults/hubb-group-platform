-- ════════════════════════════════════════════════════════════════
-- Migration 07 — survey conclusion + actual survey start time.
--   • conclusion  : surveyor's closing statement, shown as its own section
--                   on the insurer-grade report (after Recommendations).
--   • started_at  : stamped automatically the first time the surveyor edits
--                   the survey, so the report shows when it was ACTUALLY
--                   carried out rather than the booked slot.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

alter table survey_data
  add column if not exists conclusion text,
  add column if not exists started_at timestamptz;
