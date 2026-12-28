-- ════════════════════════════════════════════════════════════════
-- Migration 10 — post-quote steps for the surveyor.
--   • video_sent_at : stamped when the surveyor confirms they've sent the
--                     WhatsApp walkthrough video, so the office can chase.
--   • materials     : estimated materials list [{ item, quantity, unit }]
--                     shown to the office + on the Scope of Works.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

alter table survey_data
  add column if not exists video_sent_at timestamptz,
  add column if not exists materials jsonb default '[]'::jsonb;
