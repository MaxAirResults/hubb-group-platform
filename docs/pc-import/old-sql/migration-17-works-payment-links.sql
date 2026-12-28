-- Migration 17: works invoice payment links (Xero Phase 2)
--
-- The works are invoiced as two stages: a deposit (default 20% of the works
-- value ex VAT) on acceptance, and the balance on completion. Each raises a
-- Xero invoice (columns already added in migration 16) AND a Stripe payment
-- link so the office can send it. When that link is paid, the Stripe webhook
-- marks the matching Xero invoice paid. These columns remember the links so we
-- can match an incoming payment back to the right invoice and not double-raise.

alter table survey_jobs
  add column if not exists deposit_stripe_link  text,
  add column if not exists deposit_plink_id     text,
  add column if not exists deposit_paid_at       timestamptz,
  add column if not exists balance_stripe_link   text,
  add column if not exists balance_plink_id      text,
  add column if not exists balance_paid_at        timestamptz;
