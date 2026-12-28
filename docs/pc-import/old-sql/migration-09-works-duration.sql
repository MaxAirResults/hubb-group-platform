-- ════════════════════════════════════════════════════════════════
-- Migration 09 — surveyor's rough time estimate for the remedial works.
-- Entered on the Recommendations step; becomes the headline timescale on
-- the internal Scope of Works PDF handed to the works team.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

alter table survey_data
  add column if not exists works_duration text;
