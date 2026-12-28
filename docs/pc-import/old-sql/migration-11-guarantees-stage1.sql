-- ════════════════════════════════════════════════════════════════
-- Migration 11 — Guarantee Certificate module, STAGE 1 (schema).
-- Adds: damp-proofing flag on quote lines, guarantee-exclusions capture on
-- the survey, completion/payment fields on the job, the guarantees table,
-- and an atomic certificate-number generator.
-- Adapted to THIS codebase's table names (survey_jobs / survey_data /
-- quote_lines / profiles) — the spec's jobs/surveys names don't exist here.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

-- 1.1 — quote line classification ---------------------------------
alter table quote_lines
  add column if not exists is_damp_proofing boolean not null default false;

-- 1.2 — survey guarantee-exclusions checklist ---------------------
alter table survey_data
  add column if not exists guarantee_exclusions jsonb not null default '[]'::jsonb,
  add column if not exists guarantee_exclusions_other text,
  add column if not exists guarantee_exclusions_completed_at timestamptz;

-- Completion + payment capture (needed for the Stage 2 issue gates).
alter table survey_jobs
  add column if not exists practical_completion_date date,
  add column if not exists payment_received_at timestamptz;

-- 1.5 — atomic certificate numbering: GTE-YYYY-NNNN ----------------
create table if not exists counters (
  name  text primary key,
  value integer not null default 0
);
alter table counters enable row level security; -- server/service-role only; no policies = no client access

create or replace function next_certificate_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  yr  text := to_char(now() at time zone 'Europe/London', 'YYYY');
  key text := 'guarantee_' || yr;
  n   integer;
begin
  insert into counters (name, value) values (key, 0)
    on conflict (name) do nothing;
  -- UPDATE ... RETURNING locks the counter row → safe under concurrent issue.
  update counters set value = value + 1 where name = key returning value into n;
  return 'GTE-' || yr || '-' || lpad(n::text, 4, '0');
end;
$$;

-- 1.4 — guarantees table ------------------------------------------
create table if not exists guarantees (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references survey_jobs(id),
  survey_id uuid not null references survey_data(id),
  quote_id uuid not null references quotes(id),
  certificate_number text unique not null,

  -- snapshotted at issue, never re-read from source
  customer_name text not null,
  property_address text not null,
  defect_description text not null,
  legal_entity_name text not null,
  company_number text not null,
  guaranteed_items jsonb not null,          -- [{description, specification, quantity, unit, period_years, expiry_date}]
  excluded_items jsonb not null default '[]'::jsonb,
  guaranteed_value_ex_vat numeric(10,2) not null,
  manufacturer_guarantee_provider text,
  manufacturer_guarantee_ref text,
  exclusions jsonb not null default '[]'::jsonb,
  exclusions_other text,
  terms_version text not null,
  ibg_provider text,
  ibg_policy_number text,
  ibg_term_years integer,
  commencement_date date not null,
  expiry_date date not null,
  status text not null default 'draft' check (status in ('draft','issued','void')),
  issued_at timestamptz,
  issued_by uuid references profiles(id),
  void_reason text,
  voided_at timestamptz,
  pdf_path text,
  transferred_to text,
  transferred_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists guarantees_job_idx on guarantees (job_id);
create index if not exists guarantees_expiry_idx on guarantees (expiry_date) where status = 'issued';

-- RLS: office/management only. Surveyors have NO access (this is the pattern
-- that keeps guaranteed_value_ex_vat away from surveyors — the spec assumed an
-- existing value-hiding pattern, but there isn't one, so we gate the whole table).
alter table guarantees enable row level security;
drop policy if exists guarantees_staff_all on guarantees;
create policy guarantees_staff_all on guarantees
  for all to authenticated using (is_staff()) with check (is_staff());
