-- Migration 16: Xero accounting integration
--
-- Two things:
--   1. A tiny server-side store for the Xero OAuth2 connection. Xero access
--      tokens live ~30 min and the refresh token ROTATES on every refresh, so
--      we cannot keep them in env — the latest refresh token must be persisted
--      somewhere the serverless functions can read AND write. This table is it.
--      It is touched only by server functions using the service-role key, so
--      RLS is ON with NO policies (service role bypasses RLS; the browser, on
--      the anon key, can never read these secrets).
--   2. Columns on survey_jobs to remember which Xero invoices we raised, so we
--      never double-invoice and can mark the right one paid when Stripe confirms.

-- 1. OAuth connection store (one row per provider, e.g. 'xero').
create table if not exists app_integrations (
  provider      text primary key,
  access_token  text,
  refresh_token text,
  expires_at    timestamptz,
  tenant_id     text,
  tenant_name   text,
  connected_by  uuid references profiles(id),
  connected_at  timestamptz default now(),
  updated_at    timestamptz default now(),
  meta          jsonb default '{}'::jsonb
);

alter table app_integrations enable row level security;
-- Intentionally no policies: only the service role (server) may read/write.

-- 2. Invoice tracking on jobs.
alter table survey_jobs
  add column if not exists xero_survey_invoice_id     text,
  add column if not exists xero_survey_invoice_number text,
  add column if not exists xero_deposit_invoice_id     text,
  add column if not exists xero_deposit_invoice_number text,
  add column if not exists xero_balance_invoice_id      text,
  add column if not exists xero_balance_invoice_number  text,
  add column if not exists deposit_pct numeric;  -- optional per-job override (default 50% applied in code)
