-- ════════════════════════════════════════════════════════════════
-- Migration 12 — flag the Insurance-Backed Guarantee quote line.
-- The IBG is added as standard at ~10% of the works, VAT-applicable. This flag
-- lets us identify it (to keep it out of the 10% base and the guaranteed value).
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

alter table quote_lines
  add column if not exists is_ibg boolean not null default false;
