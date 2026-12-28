-- ════════════════════════════════════════════════════════════════
-- Migration 04 — externals inspection + occupant respiratory health.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

alter table survey_data
  add column if not exists externals jsonb default '{}'::jsonb,  -- { key: {condition, notes}, ... }
  add column if not exists respiratory_concern boolean,          -- occupant respiratory illness / vulnerability?
  add column if not exists respiratory_detail text,              -- who + condition
  add column if not exists respiratory_count text;               -- number affected
