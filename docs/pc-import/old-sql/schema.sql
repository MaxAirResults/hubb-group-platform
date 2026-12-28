-- ════════════════════════════════════════════════════════════════
-- HUBB Group Property Care — Survey & Quote Platform
-- Full database schema. Paste this whole file into:
--   Supabase Dashboard → SQL Editor → New query → Run
-- Safe to run once on a fresh project.
-- ════════════════════════════════════════════════════════════════

-- ── Tables ──────────────────────────────────────────────────────

-- Users (extends Supabase auth.users)
create table profiles (
  id uuid references auth.users primary key,
  full_name text not null,
  role text not null check (role in ('surveyor','admin','owner','manager')),
  email text not null,
  phone text,
  created_at timestamptz default now()
);

-- Survey Jobs
create table survey_jobs (
  id uuid primary key default gen_random_uuid(),
  job_number text unique not null,
  status text not null default 'booked'
    check (status in ('booked','in_progress','survey_complete',
                      'quote_pending_approval','quote_approved',
                      'quote_rejected','quote_sent','accepted',
                      'declined','cancelled')),
  assigned_surveyor_id uuid references profiles(id),
  created_by uuid references profiles(id),

  customer_name text not null,
  customer_email text not null,
  customer_phone text,
  property_address text not null,
  property_postcode text not null,
  property_type text,
  property_age text,
  tenure text,

  survey_date date,
  survey_time text,
  notes text,

  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Survey Form Data
create table survey_data (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) unique,
  surveyor_id uuid references profiles(id),

  damp_type text[],
  severity text check (severity in ('minor','moderate','severe')),
  primary_cause text,
  summary_findings text,
  technical_findings text,

  room_readings jsonb default '[]',
  recommendations jsonb default '[]',

  surveyor_signature text,
  completed_at timestamptz,

  created_at timestamptz default now()
);

-- Survey Photos
create table survey_photos (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id),
  room_name text,
  photo_url text not null,
  caption text,
  uploaded_at timestamptz default now()
);

-- Quote Lines
create table quote_lines (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id),
  sort_order int default 0,
  description text not null,
  specification text,
  quantity numeric default 1,
  unit text default 'item',
  unit_price numeric not null,
  total numeric generated always as (quantity * unit_price) stored
);

-- Quotes
create table quotes (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) unique,
  quote_number text unique not null,
  subtotal numeric,
  vat_rate numeric default 20,
  vat_amount numeric,
  total_inc_vat numeric,
  valid_days int default 30,
  valid_until date,

  submitted_for_approval_at timestamptz,
  submitted_by uuid references profiles(id),
  reviewed_by uuid references profiles(id),
  approved_at timestamptz,
  rejected_at timestamptz,
  rejection_reason text,

  sent_to_customer_at timestamptz,
  sent_by uuid references profiles(id),
  customer_response text check (customer_response in ('accepted','declined')),
  customer_responded_at timestamptz,

  created_at timestamptz default now()
);

-- Pricing Templates
create table pricing_templates (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  description text not null,
  specification text,
  unit text default 'item',
  unit_price numeric not null,
  active boolean default true
);

-- Audit log
create table audit_log (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id),
  user_id uuid references profiles(id),
  action text not null,
  detail text,
  created_at timestamptz default now()
);

-- ── Number generators ───────────────────────────────────────────

create or replace function generate_job_number()
returns text language plpgsql as $$
declare seq int;
begin
  select count(*) + 1 into seq from survey_jobs;
  return 'SRV-' || to_char(now(), 'YYYY') || '-' || lpad(seq::text, 4, '0');
end;
$$;

create or replace function generate_quote_number()
returns text language plpgsql as $$
declare seq int;
begin
  select count(*) + 1 into seq from quotes;
  return 'QT-' || to_char(now(), 'YYYY') || '-' || lpad(seq::text, 4, '0');
end;
$$;

-- ── Role helpers (SECURITY DEFINER avoids RLS recursion) ─────────

create or replace function auth_role()
returns text language sql security definer stable
set search_path = public as $$
  select role from profiles where id = auth.uid();
$$;

create or replace function is_staff()
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and role in ('admin','owner','manager')
  );
$$;

-- helper: does the caller own (is assigned to) this job?
create or replace function owns_job(p_job_id uuid)
returns boolean language sql security definer stable
set search_path = public as $$
  select exists (
    select 1 from survey_jobs
    where id = p_job_id and assigned_surveyor_id = auth.uid()
  );
$$;

-- ── Enable RLS ──────────────────────────────────────────────────

alter table profiles          enable row level security;
alter table survey_jobs       enable row level security;
alter table survey_data       enable row level security;
alter table survey_photos     enable row level security;
alter table quote_lines       enable row level security;
alter table quotes            enable row level security;
alter table pricing_templates enable row level security;
alter table audit_log         enable row level security;

-- ── RLS policies ────────────────────────────────────────────────

-- profiles: any signed-in user can read names; you manage your own row;
-- managers manage everyone.
create policy "profiles_select" on profiles
  for select to authenticated using (true);
create policy "profiles_insert_self" on profiles
  for insert to authenticated with check (auth.uid() = id);
create policy "profiles_update_self" on profiles
  for update to authenticated using (auth.uid() = id);
create policy "profiles_manager_all" on profiles
  for all to authenticated
  using (auth_role() = 'manager') with check (auth_role() = 'manager');

-- survey_jobs: surveyor sees own; staff see all; staff create; staff or
-- assigned surveyor can update.
create policy "jobs_select" on survey_jobs
  for select to authenticated
  using (assigned_surveyor_id = auth.uid() or is_staff());
create policy "jobs_insert_staff" on survey_jobs
  for insert to authenticated with check (is_staff());
create policy "jobs_update" on survey_jobs
  for update to authenticated
  using (assigned_surveyor_id = auth.uid() or is_staff());

-- survey_data: assigned surveyor or staff.
create policy "survey_data_select" on survey_data
  for select to authenticated
  using (surveyor_id = auth.uid() or owns_job(job_id) or is_staff());
create policy "survey_data_insert" on survey_data
  for insert to authenticated
  with check (surveyor_id = auth.uid() or owns_job(job_id) or is_staff());
create policy "survey_data_update" on survey_data
  for update to authenticated
  using (surveyor_id = auth.uid() or owns_job(job_id) or is_staff());

-- survey_photos: assigned surveyor or staff.
create policy "photos_select" on survey_photos
  for select to authenticated using (owns_job(job_id) or is_staff());
create policy "photos_insert" on survey_photos
  for insert to authenticated with check (owns_job(job_id) or is_staff());
create policy "photos_delete" on survey_photos
  for delete to authenticated using (owns_job(job_id) or is_staff());

-- quote_lines: assigned surveyor or staff.
create policy "quote_lines_select" on quote_lines
  for select to authenticated using (owns_job(job_id) or is_staff());
create policy "quote_lines_write" on quote_lines
  for all to authenticated
  using (owns_job(job_id) or is_staff())
  with check (owns_job(job_id) or is_staff());

-- quotes: assigned surveyor or staff. (Approve/send restricted in app logic.)
create policy "quotes_select" on quotes
  for select to authenticated using (owns_job(job_id) or is_staff());
create policy "quotes_insert" on quotes
  for insert to authenticated with check (owns_job(job_id) or is_staff());
create policy "quotes_update" on quotes
  for update to authenticated using (owns_job(job_id) or is_staff());

-- pricing_templates: everyone reads; only managers edit.
create policy "pricing_select" on pricing_templates
  for select to authenticated using (true);
create policy "pricing_manager_all" on pricing_templates
  for all to authenticated
  using (auth_role() = 'manager') with check (auth_role() = 'manager');

-- audit_log: staff read; any signed-in user can append.
create policy "audit_select_staff" on audit_log
  for select to authenticated using (is_staff());
create policy "audit_insert" on audit_log
  for insert to authenticated with check (auth.uid() is not null);

-- ── Seed pricing templates ──────────────────────────────────────

insert into pricing_templates (category, description, specification, unit, unit_price) values
('damp_proofing', 'Chemical DPC Injection', 'Silicone cream injection to masonry at 150mm centres, single course', 'm', 45.00),
('damp_proofing', 'Waterproof Render System', 'Three coat waterproof render to internal wall face', 'm2', 65.00),
('damp_proofing', 'Drainage membrane', 'Cavity drain membrane, tanked and sealed at perimeter', 'm2', 55.00),
('mould_remediation', 'HEPA Mould Treatment — Minor', 'Full biocide treatment, HEPA vacuum, anti-mould coating — 1 room', 'item', 350.00),
('mould_remediation', 'HEPA Mould Treatment — Moderate', 'Full biocide treatment, HEPA vacuum, anti-mould coating — up to 3 rooms', 'item', 750.00),
('mould_remediation', 'HEPA Mould Treatment — Severe', 'Full containment, biocide treatment, HEPA vacuum, anti-mould coating — whole property', 'item', 1400.00),
('ventilation', 'PIV Unit Supply and Install', 'Positive input ventilation unit, loft-mounted, includes commissioning', 'item', 595.00),
('ventilation', 'Extractor Fan — Bathroom', 'Humidity-controlled extractor fan, supply and install', 'item', 185.00),
('ventilation', 'Extractor Fan — Kitchen', 'Humidity-controlled extractor fan, supply and install', 'item', 195.00),
('survey', 'Damp and Mould Survey', 'Full room-by-room survey, moisture readings, written report', 'item', 200.00),
('survey', 'Follow-up Survey', 'Post-remediation check survey and report', 'item', 120.00);

-- ════════════════════════════════════════════════════════════════
-- Done. Next: create the "survey-files" storage bucket and run
-- supabase/storage.sql for its access policies.
-- ════════════════════════════════════════════════════════════════
