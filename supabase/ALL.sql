-- HUBB Group operations platform - full schema. Paste into Supabase -> SQL Editor -> Run (once, on a new project).
-- Create the private storage bucket 'hubb-files' BEFORE running (Storage -> New bucket).

-- === 001_divisions_auth.sql ===
-- ════════════════════════════════════════════════════════════════
-- 001 - Divisions, profiles, membership, RLS helpers
-- HUBB Group operations platform. Run in Supabase → SQL Editor, in order.
-- Pattern follows hubb-survey-platform (SECURITY DEFINER helpers so policies
-- never recurse), extended so EVERY business row belongs to a division.
-- ════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ── Divisions ───────────────────────────────────────────────────
-- One row per team (Leak Detection, Property Care, later Drainage…). Each
-- has its own legal entity, numbering, billing model and pay rules.
create table divisions (
  id                        uuid primary key default gen_random_uuid(),
  slug                      text unique not null,          -- 'leak_detection'
  name                      text not null,                 -- 'Leak Detection'
  legal_entity              text not null,                 -- 'HUBB Group Maintenance Ltd'
  accent                    text not null default '#f5c518',
  vat_rate                  numeric not null default 20,
  active                    boolean not null default true,
  job_prefix                text not null,                 -- 'LD' → LD-2026-0001
  field_role                text not null default 'engineer' check (field_role in ('engineer','surveyor')),
  field_label               text not null default 'Engineer',
  report_label              text not null default 'Report',
  billing                   text not null default 'time_and_materials' check (billing in ('time_and_materials','quote')),
  -- Customer invoice: materials go on at cost + this
  materials_markup_pct      numeric,                       -- Leak: 45
  -- Engineer pay = share of what was invoiced on the job
  pay_labour_share_pct      numeric,                       -- Leak: 45
  pay_gas_share_pct         numeric,                       -- Leak: 50
  pay_materials_reimburse_pct numeric default 100,
  pay_materials_cap         numeric,                       -- most reimbursed on one job (TBC)
  created_at                timestamptz default now()
);

-- ── Profiles (extends auth.users) ───────────────────────────────
-- No role here: roles are per division (division_members). The one global
-- flag is is_group_owner - sees and manages every division.
create table profiles (
  id              uuid primary key references auth.users on delete cascade,
  full_name       text not null,
  email           text not null,
  phone           text,
  is_group_owner  boolean not null default false,
  active          boolean not null default true,
  last_division_id uuid references divisions(id),
  created_at      timestamptz default now()
);

-- ── Membership: the security boundary ───────────────────────────
-- One row per (division, person). This is what RLS reads.
create table division_members (
  division_id  uuid not null references divisions(id) on delete cascade,
  profile_id   uuid not null references profiles(id) on delete cascade,
  role         text not null check (role in ('admin','manager','engineer','surveyor')),
  created_at   timestamptz default now(),
  primary key (division_id, profile_id)
);

-- ── Helpers (SECURITY DEFINER: evaluated without RLS, no recursion) ──
create or replace function is_group_owner()
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce((select is_group_owner from profiles where id = auth.uid()), false);
$$;

create or replace function in_division(p_division uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select is_group_owner() or exists (
    select 1 from division_members where division_id = p_division and profile_id = auth.uid());
$$;

-- Role in a division. Group owner is admin everywhere.
create or replace function division_role(p_division uuid)
returns text language sql security definer stable set search_path = public as $$
  select case when is_group_owner() then 'admin'
    else (select role from division_members where division_id = p_division and profile_id = auth.uid()) end;
$$;

create or replace function is_division_staff(p_division uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select division_role(p_division) in ('admin','manager');
$$;

create or replace function is_division_admin(p_division uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select division_role(p_division) = 'admin';
$$;

create or replace function my_division_ids()
returns setof uuid language sql security definer stable set search_path = public as $$
  select case when is_group_owner() then id else null end from divisions
  union
  select division_id from division_members where profile_id = auth.uid();
$$;

-- ── RLS ─────────────────────────────────────────────────────────
alter table divisions        enable row level security;
alter table profiles         enable row level security;
alter table division_members enable row level security;

-- divisions: you see the ones you belong to; only the group owner edits.
create policy "divisions_select" on divisions for select to authenticated
  using (in_division(id));
create policy "divisions_owner_all" on divisions for all to authenticated
  using (is_group_owner()) with check (is_group_owner());

-- profiles: names are visible to anyone who shares a division with you;
-- you manage your own row; division admins and the owner manage members.
create policy "profiles_select" on profiles for select to authenticated
  using (id = auth.uid() or is_group_owner() or exists (
    select 1 from division_members m where m.profile_id = profiles.id
      and m.division_id in (select my_division_ids())));
create policy "profiles_update_self" on profiles for update to authenticated
  using (id = auth.uid());
create policy "profiles_owner_all" on profiles for all to authenticated
  using (is_group_owner()) with check (is_group_owner());

-- division_members: visible within the division; admins of that division
-- (or the owner) add and remove.
create policy "members_select" on division_members for select to authenticated
  using (in_division(division_id));
create policy "members_admin_all" on division_members for all to authenticated
  using (is_division_admin(division_id)) with check (is_division_admin(division_id));

-- ── Seed the two divisions ──────────────────────────────────────
insert into divisions (slug, name, legal_entity, accent, job_prefix, field_role, field_label, report_label, billing,
  materials_markup_pct, pay_labour_share_pct, pay_gas_share_pct, pay_materials_reimburse_pct, pay_materials_cap) values
('leak_detection', 'Leak Detection', 'HUBB Group Maintenance Ltd', '#22d3ee', 'LD', 'engineer', 'Engineer',
  'Leak Detection Report', 'time_and_materials', 45, 45, 50, 100, null),
('property_care', 'Property Care', 'HUBB Group Property Care Ltd', '#f5c518', 'PC', 'surveyor', 'Surveyor',
  'Damp & Mould Survey', 'quote', null, null, null, 100, null);

-- === 002_jobs_core.sql ===
-- ════════════════════════════════════════════════════════════════
-- 002 - The shared core: jobs, time, materials, reports, invoices, pay
-- Every table carries division_id and is scoped by it in RLS.
-- Office (admin/manager) sees the division's rows; field staff see the jobs
-- assigned to them and the rows hanging off those jobs.
-- ════════════════════════════════════════════════════════════════

-- ── Counters + job numbers (per division, per year) ─────────────
create table counters (
  division_id uuid not null references divisions(id) on delete cascade,
  kind        text not null,            -- 'job' | 'invoice'
  year        int  not null,
  value       int  not null default 0,
  primary key (division_id, kind, year)
);

create or replace function next_number(p_division uuid, p_kind text)
returns text language plpgsql security definer set search_path = public as $$
declare v int; pfx text; yr int := extract(year from now());
begin
  insert into counters (division_id, kind, year, value) values (p_division, p_kind, yr, 1)
    on conflict (division_id, kind, year) do update set value = counters.value + 1
    returning value into v;
  select job_prefix into pfx from divisions where id = p_division;
  return case when p_kind = 'invoice' then 'INV-' || pfx || '-' else pfx || '-' || yr || '-' end || lpad(v::text, 4, '0');
end;
$$;

-- ── Jobs ────────────────────────────────────────────────────────
-- A job arrives already BOOKED (GHL appointment webhook, or keyed in by the
-- office). Status values are per division (see src/lib/status.js); the
-- column is free text so a division can have its own pipeline.
create table jobs (
  id                 uuid primary key default gen_random_uuid(),
  division_id        uuid not null references divisions(id),
  job_number         text not null,
  status             text not null default 'booked',
  priority           text not null default 'standard' check (priority in ('standard','urgent','emergency')),
  source             text,
  customer_name      text not null,
  customer_phone     text,
  customer_email     text,
  address            text not null,
  postcode           text not null,
  reported           text,
  scheduled_date     date,
  scheduled_time     text,
  assigned_to        uuid references profiles(id),
  -- GHL provenance: the keys the reconciler matches on
  ghl_contact_id     text,
  ghl_appointment_id text,
  ghl_opportunity_id text,
  synced_at          timestamptz,
  created_by         uuid references profiles(id),
  created_at         timestamptz default now(),
  updated_at         timestamptz default now(),
  unique (division_id, job_number)
);
create index jobs_division_status on jobs (division_id, status);
create index jobs_assigned on jobs (assigned_to, scheduled_date);
create unique index jobs_ghl_appt on jobs (ghl_appointment_id) where ghl_appointment_id is not null;

-- ── Time: the on-site clock ─────────────────────────────────────
-- On-site time only. "I'm on site" opens a row; the report closes it with
-- the hours the engineer confirms. Billable hours = what the customer pays
-- for and the base for the engineer's labour share.
create table time_entries (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references jobs(id) on delete cascade,
  division_id   uuid not null references divisions(id),
  profile_id    uuid not null references profiles(id),
  date          date not null,
  start_time    text,
  end_time      text,
  hours         numeric,                 -- null while clocked on
  kind          text not null default 'on_site' check (kind in ('on_site','other')),
  billable      boolean not null default true,
  out_of_hours  boolean not null default false,
  note          text,
  source        text,                    -- 'clock' | 'report' | 'office'
  created_at    timestamptz default now()
);
create index time_entries_job on time_entries (job_id);

-- ── Materials, at cost ──────────────────────────────────────────
create table materials (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references jobs(id) on delete cascade,
  division_id  uuid not null references divisions(id),
  profile_id   uuid references profiles(id),
  description  text not null,
  supplier     text,
  qty          numeric not null default 1,
  unit_cost    numeric not null default 0,
  source       text,                     -- 'report' | 'office'
  created_at   timestamptz default now()
);
create index materials_job on materials (job_id);

-- ── Leak Detection report ───────────────────────────────────────
-- Division-specific form; other divisions get their own table. Columns
-- mirror the current customer report (see leakReportSchema.js):
-- cover → 1.1 general information → 1.2 property assessment →
-- 1.3 origin and causes → 1.4 repairs & remediation → 1.5 sign-off.
create table leak_reports (
  job_id                     uuid primary key references jobs(id) on delete cascade,
  division_id                uuid not null references divisions(id),
  submitted_by               uuid references profiles(id),
  submitted_at               timestamptz,
  -- cover
  arrived_at                 text,
  occupant_present           text,
  property_type              text,
  -- 1.1 general information
  work_title                 text,
  work_description           text,
  damage_and_recommendations text,
  limitations                text,
  methods                    text[] default '{}',
  -- 1.2 property assessment: { standing_water, tank_cylinder_boiler, cracks, visible_damage } → yes | no | na
  checklist                  jsonb not null default '{}',
  -- 1.3 origin and causes
  leak_found                 text,
  system                     text,
  location                   text,
  cause                      text,
  cause_other                text,
  -- 1.4 repairs & remediation
  repair_completed           text,
  remedial_required          text,
  drying_required            text,
  remedial_estimate          text,
  -- the sheet (invoice + pay) - not printed on the report
  hours                      numeric,
  tracer_gas                 boolean default false,
  out_of_hours               boolean default false,
  office_notes               text,
  -- 1.5 sign-off: engineer only
  engineer_signature_path    text,
  signed_at                  timestamptz,
  pdf_path                   text,
  -- Held until the customer pays, then emailed automatically.
  sent_at                    timestamptz,
  sent_to                    text,
  created_at                 timestamptz default now()
);

-- Photos attach to a section of the report; numbered in this order on the
-- document and repeated in the media summary.
create table report_photos (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references jobs(id) on delete cascade,
  division_id uuid not null references divisions(id),
  step        text not null check (step in ('site','works','assessment','origin','repairs')),
  path        text not null,
  caption     text,
  sort        int default 0,
  uploaded_at timestamptz default now()
);

-- ── Invoices ────────────────────────────────────────────────────
-- Raised by the system on submit for time-and-materials divisions, through
-- THIS division's Xero. Lines are kept here as the source of truth.
create table invoices (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid not null references jobs(id) on delete cascade,
  division_id      uuid not null references divisions(id),
  number           text,
  status           text not null default 'draft' check (status in ('draft','raised','paid','void')),
  auto             boolean not null default false,
  lines            jsonb not null default '[]',   -- [{description, qty, unit, unit_price, tbc}]
  subtotal         numeric,
  vat              numeric,
  total            numeric,
  xero_invoice_id  text,
  xero_invoice_number text,
  payment_link     text,
  raised_at        timestamptz,
  paid_at          timestamptz,
  paid_via         text,                 -- 'stripe' | 'xero' | 'manual'
  created_at       timestamptz default now()
);
create index invoices_job on invoices (job_id);

-- ── Engineer pay ────────────────────────────────────────────────
-- One row per submitted job: the engineer's share of that invoice. Held
-- until the customer pays; `earned` is the customer-paid date and decides
-- which month's run it falls in (paid on the 16th for the previous month).
create table pay_items (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references jobs(id) on delete cascade,
  division_id     uuid not null references divisions(id),
  profile_id      uuid not null references profiles(id),
  date            date not null,         -- submitted
  earned          date,                  -- customer paid
  hours           numeric not null default 0,
  labour          numeric not null default 0,
  gas             numeric not null default 0,
  materials       numeric not null default 0,
  materials_cost  numeric not null default 0,
  capped          boolean not null default false,
  total           numeric not null default 0,
  status          text not null default 'held' check (status in ('held','due','approved','paid')),
  approved_by     uuid references profiles(id),
  approved_at     timestamptz,
  paid_at         timestamptz,
  created_at      timestamptz default now(),
  unique (job_id, profile_id)
);
create index pay_items_run on pay_items (division_id, earned);

-- ── Rate cards ──────────────────────────────────────────────────
create table rate_cards (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references divisions(id) on delete cascade,
  category     text not null,
  description  text not null,
  unit         text not null default 'item',
  unit_price   numeric,                  -- null = to confirm
  active       boolean not null default true
);

-- ── Activity log ────────────────────────────────────────────────
create table activity (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid references jobs(id) on delete cascade,
  division_id  uuid not null references divisions(id),
  actor_id     uuid references profiles(id),
  actor_label  text,                     -- 'System' | 'GHL' | 'Stripe' when not a person
  what         text not null,
  at           timestamptz default now()
);
create index activity_job on activity (job_id, at desc);

-- ── Helpers for job-level access ────────────────────────────────
create or replace function job_division(p_job uuid)
returns uuid language sql security definer stable set search_path = public as $$
  select division_id from jobs where id = p_job;
$$;

create or replace function assigned_to_me(p_job uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from jobs where id = p_job and assigned_to = auth.uid());
$$;

-- Can the caller see this job? Office of the division, or the engineer it's
-- assigned to.
create or replace function can_see_job(p_job uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select is_division_staff(job_division(p_job)) or assigned_to_me(p_job);
$$;

-- ── RLS ─────────────────────────────────────────────────────────
alter table counters      enable row level security;   -- touched only via next_number()
alter table jobs          enable row level security;
alter table time_entries  enable row level security;
alter table materials     enable row level security;
alter table leak_reports  enable row level security;
alter table report_photos enable row level security;
alter table invoices      enable row level security;
alter table pay_items     enable row level security;
alter table rate_cards    enable row level security;
alter table activity      enable row level security;

-- jobs
create policy "jobs_select" on jobs for select to authenticated
  using (is_division_staff(division_id) or assigned_to = auth.uid());
create policy "jobs_insert_staff" on jobs for insert to authenticated
  with check (is_division_staff(division_id));
create policy "jobs_update" on jobs for update to authenticated
  using (is_division_staff(division_id) or assigned_to = auth.uid());

-- rows that hang off a job: visible/editable if you can see the job
create policy "time_rw" on time_entries for all to authenticated
  using (can_see_job(job_id)) with check (can_see_job(job_id) and in_division(division_id));
create policy "materials_rw" on materials for all to authenticated
  using (can_see_job(job_id)) with check (can_see_job(job_id) and in_division(division_id));
create policy "reports_rw" on leak_reports for all to authenticated
  using (can_see_job(job_id)) with check (can_see_job(job_id) and in_division(division_id));
create policy "photos_rw" on report_photos for all to authenticated
  using (can_see_job(job_id)) with check (can_see_job(job_id) and in_division(division_id));

-- invoices: office reads/writes; the engineer can see the one for their job
create policy "invoices_select" on invoices for select to authenticated
  using (can_see_job(job_id));
create policy "invoices_staff_write" on invoices for all to authenticated
  using (is_division_staff(division_id)) with check (is_division_staff(division_id));

-- pay: engineers see their own; office sees the division's; admins approve/pay
create policy "pay_select" on pay_items for select to authenticated
  using (profile_id = auth.uid() or is_division_staff(division_id));
create policy "pay_admin_write" on pay_items for update to authenticated
  using (is_division_admin(division_id)) with check (is_division_admin(division_id));

-- rate cards: anyone in the division reads; admins edit
create policy "rates_select" on rate_cards for select to authenticated using (in_division(division_id));
create policy "rates_admin_all" on rate_cards for all to authenticated
  using (is_division_admin(division_id)) with check (is_division_admin(division_id));

-- activity: readable if you can see the job; anyone in the division appends
create policy "activity_select" on activity for select to authenticated
  using ((job_id is null and is_division_staff(division_id)) or can_see_job(job_id));
create policy "activity_insert" on activity for insert to authenticated
  with check (in_division(division_id));

-- ── Seed Leak Detection rates ───────────────────────────────────
insert into rate_cards (division_id, category, description, unit, unit_price)
select id, 'Labour', 'Leak detection - hourly rate', 'hr', 110 from divisions where slug = 'leak_detection';
insert into rate_cards (division_id, category, description, unit, unit_price)
select id, 'Labour', 'Out-of-hours - hourly rate', 'hr', null from divisions where slug = 'leak_detection';
insert into rate_cards (division_id, category, description, unit, unit_price)
select id, 'Detection', 'Tracer gas detection', 'item', 250 from divisions where slug = 'leak_detection';

-- === 003_integrations.sql ===
-- ════════════════════════════════════════════════════════════════
-- 003 - Per-division integrations (Xero, GHL, Stripe, WhatsApp)
-- Credentials live PER DIVISION in the database, never in env. The table is
-- service-role only (RLS on, no policies) - exactly how app_integrations
-- works in hubb-survey-platform, keyed (division, provider) instead of
-- just provider. The browser gets only the status view.
-- ════════════════════════════════════════════════════════════════

create table division_integrations (
  division_id    uuid not null references divisions(id) on delete cascade,
  provider       text not null check (provider in ('xero','ghl','stripe','whatsapp')),
  -- OAuth (Xero): rotating refresh token; tenant = the org
  access_token   text,
  refresh_token  text,
  expires_at     timestamptz,
  -- Static secrets (GHL PIT token, Stripe secret key, webhook secrets)
  secret         text,
  external_id    text,                   -- Xero tenant id / GHL location id / Stripe account id
  external_name  text,                   -- shown to the office: 'HUBB Group Maintenance Ltd'
  config         jsonb not null default '{}',  -- calendars, pipeline + stage ids, Xero account codes…
  connected_by   uuid references profiles(id),
  connected_at   timestamptz,
  updated_at     timestamptz default now(),
  primary key (division_id, provider)
);
alter table division_integrations enable row level security;
-- No policies on purpose: only the service role (server functions) reads this.

-- What the office is allowed to see: connected or not, and the account name.
create view division_integration_status with (security_invoker = false) as
  select division_id, provider,
         (coalesce(access_token, secret) is not null) as connected,
         external_name, expires_at, updated_at
  from division_integrations;
grant select on division_integration_status to authenticated;

-- One empty slot per provider per division, so the Integrations page always
-- has four rows to show.
insert into division_integrations (division_id, provider)
select d.id, p.provider from divisions d cross join (values ('xero'),('ghl'),('stripe'),('whatsapp')) as p(provider)
on conflict do nothing;

-- Xero OAuth *app* credentials (client id/secret/redirect) stay in env: one
-- Xero app connects to many orgs. What's per division is the tenant + tokens.

-- === 004_storage.sql ===
-- ════════════════════════════════════════════════════════════════
-- 004 - Storage: one private bucket, division-scoped paths
-- Create the bucket first: Storage → New bucket → "hubb-files" (private).
-- Objects live at  <division_id>/<job_id>/<file>  so the first two path
-- segments are the access check.
-- ════════════════════════════════════════════════════════════════

create or replace function storage_allowed(object_name text)
returns boolean language plpgsql security definer stable set search_path = public as $$
declare div uuid; jid uuid;
begin
  begin
    div := split_part(object_name, '/', 1)::uuid;
    jid := split_part(object_name, '/', 2)::uuid;
  exception when others then
    return is_group_owner();
  end;
  return is_division_staff(div) or (job_division(jid) = div and assigned_to_me(jid));
end;
$$;

create policy "hubb_files_select" on storage.objects for select to authenticated
  using (bucket_id = 'hubb-files' and storage_allowed(name));
create policy "hubb_files_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'hubb-files' and storage_allowed(name));
create policy "hubb_files_update" on storage.objects for update to authenticated
  using (bucket_id = 'hubb-files' and storage_allowed(name));
create policy "hubb_files_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hubb-files' and storage_allowed(name));

-- === 005_messages_settings.sql ===
-- ════════════════════════════════════════════════════════════════
-- 005 - Messages log, document/template settings, auto-profiles,
--       and the policies the engineer's submit needs until the
--       server-side submit function exists.
-- ════════════════════════════════════════════════════════════════

-- Everything sent to a customer, by whom, on which channel.
create table messages (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid references jobs(id) on delete cascade,
  division_id  uuid not null references divisions(id),
  at           timestamptz default now(),
  channel      text not null check (channel in ('whatsapp','email','sms')),
  to_addr      text,
  template     text,
  by_label     text,                     -- 'System' or a person's name
  status       text not null default 'queued',  -- queued | sent | delivered | failed
  subject      text,
  body         text,
  provider_id  text                      -- GHL message id / email id once sent
);
create index messages_job on messages (job_id, at desc);
alter table messages enable row level security;
create policy "messages_select" on messages for select to authenticated using (can_see_job(job_id));
create policy "messages_insert" on messages for insert to authenticated with check (in_division(division_id));

-- What prints on the documents, and the automatic message templates.
alter table divisions
  add column company   jsonb not null default '{}',
  add column templates jsonb not null default '{}';

update divisions set
  company = '{"address":"Earls Colne, Colchester, Essex","phone":"01787 000 000","email":"leaks@hubbgroupltd.co.uk","website":"hubbgroupltd.co.uk","company_no":"TBC","vat_no":"TBC","bank":"HUBB Group Maintenance Ltd · sort code TBC · account TBC","payment_terms":"Payment is due on receipt. Your report is released as soon as payment clears."}',
  templates = '{
    "booking_confirmed": {"channel":"whatsapp","body":"Hi {{first_name}}, your leak detection visit is booked for {{date}} at {{time}}. Our engineer {{engineer}} will call ahead. Job ref {{job_number}} - HUBB Group."},
    "on_the_way": {"channel":"whatsapp","body":"Hi {{first_name}}, {{engineer}} from HUBB Group is on the way to {{postcode}} and should be with you shortly."},
    "invoice": {"channel":"email","subject":"Your HUBB Group invoice {{invoice_number}}","body":"Hi {{first_name}},\n\nThanks for having us out today. Your invoice {{invoice_number}} for {{total}} is attached, and you can pay securely here: {{payment_link}}\n\nYour Leak Detection Report will be emailed to you automatically as soon as payment is received.\n\nHUBB Group Maintenance Ltd"},
    "report": {"channel":"email","subject":"Your Leak Detection Report - {{job_number}}","body":"Hi {{first_name}},\n\nThank you for your payment. Your Leak Detection Report for {{address}} is attached.\n\nIf you have any questions about the findings, reply to this email or call us on {{company_phone}}.\n\nHUBB Group Maintenance Ltd"},
    "payment_reminder": {"channel":"whatsapp","body":"Hi {{first_name}}, a reminder that invoice {{invoice_number}} for {{total}} is still outstanding. Pay here: {{payment_link}} - your report is sent the moment it clears. Thanks, HUBB Group."}
  }'
where slug = 'leak_detection';

update divisions set
  company = '{"address":"Earls Colne, Colchester, Essex","phone":"01787 000 000","email":"hello@hubbgroupltd.co.uk","website":"hubbgroupltd.co.uk","company_no":"TBC","vat_no":"TBC"}'
where slug = 'property_care';

-- A profile row appears the moment a user is created in Authentication →
-- Users, so the office can assign them to a division straight away.
create or replace function handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Until the server-side submit function exists, the engineer's own submit
-- writes the invoice and the pay item for the job they are assigned to.
-- Tighten these back to staff-only once that function is live.
create policy "invoices_engineer_insert" on invoices for insert to authenticated
  with check (assigned_to_me(job_id));
create policy "invoices_engineer_update" on invoices for update to authenticated
  using (assigned_to_me(job_id));
create policy "pay_engineer_insert" on pay_items for insert to authenticated
  with check (profile_id = auth.uid() and assigned_to_me(job_id));
create policy "pay_engineer_delete" on pay_items for delete to authenticated
  using (profile_id = auth.uid() and assigned_to_me(job_id) and status = 'held');
-- Customer payment pages mark the invoice paid without a login: that is a
-- server function too. For now the office marks paid by hand.


-- === 007_notes.sql ===
-- 007 - Notes. On a job, or on a customer (follows them onto every job).
-- visibility: 'office' = office only, engineers never see it (enforced here,
-- not just in the app); 'shared' = office and the engineer on the job.
-- customer_key = the normalised phone or email the app matches customers on.
create table notes (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references divisions(id),
  job_id       uuid references jobs(id) on delete cascade,
  customer_key text,
  author_id    uuid references profiles(id),
  visibility   text not null default 'office' check (visibility in ('office','shared')),
  body         text not null,
  at           timestamptz default now()
);
create index notes_job on notes (job_id, at desc);
create index notes_customer on notes (division_id, customer_key, at desc);
alter table notes enable row level security;

-- Office sees everything in the division. An engineer sees only shared notes,
-- and only on jobs assigned to them.
create policy "notes_select" on notes for select to authenticated
  using (is_division_staff(division_id)
      or (visibility = 'shared' and job_id is not null and assigned_to_me(job_id)));
-- Office writes either kind; an engineer can only write shared notes on their own job.
create policy "notes_insert" on notes for insert to authenticated
  with check (author_id = auth.uid() and (
      is_division_staff(division_id)
      or (visibility = 'shared' and job_id is not null and assigned_to_me(job_id))));
create policy "notes_delete" on notes for delete to authenticated
  using (author_id = auth.uid() or is_division_staff(division_id));

-- === 008_receipts.sql ===
-- 008 - receipts are photos on the sheet step (internal: never on the customer report)
alter table report_photos drop constraint if exists report_photos_step_check;
alter table report_photos add constraint report_photos_step_check
  check (step in ('site','works','assessment','origin','repairs','receipts'));

-- === 009_card_machine.sql ===
-- 009 - the engineer takes payment on the card machine and marks the job paid
-- on site. That releases the held report and their own pay item. Tighten to
-- a server function once payments reconcile against Xero/Stripe.
create policy "pay_engineer_release" on pay_items for update to authenticated
  using (profile_id = auth.uid() and assigned_to_me(job_id) and status = 'held')
  with check (profile_id = auth.uid() and status in ('held','due'));

-- === 010_job_sheet.sql ===
-- 010 - the job sheet is filed separately from the report
alter table leak_reports add column if not exists sheet_submitted_at timestamptz;

-- === 011_multi_day.sql ===
-- 011 - multi-day jobs. One job sheet per day on site (a "visit"), invoiced
-- day by day unless the office has agreed one invoice at the end with the
-- customer. The engineer marks each day "job complete" or "continuing", and
-- a continuing job goes back to Booked for the next date.

create table if not exists visits (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references jobs(id) on delete cascade,
  division_id   uuid not null references divisions(id),
  profile_id    uuid not null references profiles(id),
  day_no        int  not null default 1,
  date          date not null,
  arrived_at    text,
  left_at       text,
  hours         numeric not null default 0,
  tracer_gas    boolean not null default false,
  out_of_hours  boolean not null default false,
  summary       text,                             -- what was done that day, for the customer
  office_notes  text,
  continues     boolean not null default false,   -- more days to follow
  next_date     date,
  next_time     text,
  invoice_id    uuid references invoices(id) on delete set null,
  submitted_at  timestamptz default now(),
  created_at    timestamptz default now(),
  unique (job_id, day_no)
);
create index if not exists visits_job on visits (job_id, day_no);

-- Per job: invoice every day (default) or one invoice at the end, as agreed
-- with the customer.
alter table jobs add column if not exists invoice_each_day boolean not null default true;

-- Everything the sheet files hangs off its visit.
alter table materials     add column if not exists visit_id uuid references visits(id) on delete set null;
alter table time_entries  add column if not exists visit_id uuid references visits(id) on delete set null;
alter table report_photos add column if not exists visit_id uuid references visits(id) on delete set null;
alter table invoices      add column if not exists visit_id uuid references visits(id) on delete set null;
-- "Work carried out" printed on the invoice: the day's summary, or every day's on a single invoice.
alter table invoices      add column if not exists notes text;

-- One pay item per visit (was one per job).
alter table pay_items add column if not exists visit_id uuid references visits(id) on delete cascade;
alter table pay_items drop constraint if exists pay_items_job_id_profile_id_key;
create unique index if not exists pay_items_visit on pay_items (visit_id, profile_id) where visit_id is not null;

alter table visits enable row level security;
create policy "visits_rw" on visits for all to authenticated
  using (can_see_job(job_id)) with check (can_see_job(job_id) and in_division(division_id));

-- Backfill: a job sheet filed before this migration becomes day 1.
insert into visits (job_id, division_id, profile_id, day_no, date, arrived_at, hours, tracer_gas, out_of_hours, office_notes, continues, submitted_at)
select r.job_id, r.division_id, coalesce(r.submitted_by, j.assigned_to), 1, coalesce(j.scheduled_date, r.sheet_submitted_at::date),
       r.arrived_at, coalesce(r.hours, 0), coalesce(r.tracer_gas, false), coalesce(r.out_of_hours, false), r.office_notes, false, r.sheet_submitted_at
from leak_reports r join jobs j on j.id = r.job_id
where r.sheet_submitted_at is not null and coalesce(r.submitted_by, j.assigned_to) is not null
  and not exists (select 1 from visits v where v.job_id = r.job_id);
update invoices i set visit_id = v.id from visits v where v.job_id = i.job_id and i.visit_id is null and v.day_no = 1;
update visits v set invoice_id = i.id from invoices i where i.visit_id = v.id and v.invoice_id is null;
update pay_items p set visit_id = v.id from visits v where v.job_id = p.job_id and p.visit_id is null and v.day_no = 1;
update materials m set visit_id = v.id from visits v where v.job_id = m.job_id and m.visit_id is null and m.source = 'report' and v.day_no = 1;
update time_entries t set visit_id = v.id from visits v where v.job_id = t.job_id and t.visit_id is null and t.source = 'report' and v.day_no = 1;

-- The "On my way" step is gone; "I'm on site" stays.
update divisions set templates = templates - 'on_the_way' where templates ? 'on_the_way';
-- 012 - a second engineer on site. The lead (the engineer the job is assigned
-- to) does the report and the job sheet; on the sheet they can say who was
-- with them and for how long. The customer is charged per engineer per hour,
-- and the second engineer gets their labour share on that day, released when
-- the customer pays, exactly like the lead's.

alter table visits add column if not exists helper_id    uuid references profiles(id);
alter table visits add column if not exists helper_hours numeric not null default 0;

-- Someone who was the second engineer on a day can see that job (read-only
-- in practice: their pay line and the job it came from).
create or replace function helped_on(p_job uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from visits where job_id = p_job and helper_id = auth.uid());
$$;

create or replace function can_see_job(p_job uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select is_division_staff(job_division(p_job)) or assigned_to_me(p_job) or helped_on(p_job);
$$;

drop policy if exists "jobs_select" on jobs;
create policy "jobs_select" on jobs for select to authenticated
  using (is_division_staff(division_id) or assigned_to = auth.uid() or helped_on(id));

-- The lead writes the second engineer's pay item for the day, and releases it
-- (with their own) when the customer pays on the card machine.
drop policy if exists "pay_engineer_insert" on pay_items;
create policy "pay_engineer_insert" on pay_items for insert to authenticated
  with check (assigned_to_me(job_id) and (profile_id = auth.uid()
    or exists (select 1 from visits v where v.id = pay_items.visit_id and v.helper_id = pay_items.profile_id)));
drop policy if exists "pay_engineer_delete" on pay_items;
create policy "pay_engineer_delete" on pay_items for delete to authenticated
  using (assigned_to_me(job_id) and status = 'held');
drop policy if exists "pay_engineer_release" on pay_items;
create policy "pay_engineer_release" on pay_items for update to authenticated
  using (assigned_to_me(job_id) and status = 'held')
  with check (assigned_to_me(job_id) and status in ('held','due'));
-- 013 - the office can put a second engineer on a job up front. The day sheet
-- starts with them picked; the lead can still change it on the day.
alter table jobs add column if not exists helper_id uuid references profiles(id);

create or replace function helped_on(p_job uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from jobs where id = p_job and helper_id = auth.uid())
      or exists (select 1 from visits where job_id = p_job and helper_id = auth.uid());
$$;

drop policy if exists "jobs_select" on jobs;
create policy "jobs_select" on jobs for select to authenticated
  using (is_division_staff(division_id) or assigned_to = auth.uid() or helped_on(id));
-- 014 - job sheet detail. Hours split by rate (rate 1 standard, rate 2 out
-- of hours) for the lead and the second engineer; tracer gas by the bottle;
-- a return visit the engineer requests and the office confirms with the
-- customer. Card-machine receipts are report_photos with step 'card_receipt'.
alter table visits add column if not exists ooh_hours        numeric not null default 0;
alter table visits add column if not exists helper_ooh_hours numeric not null default 0;
alter table visits add column if not exists tracer_bottles   int     not null default 0;
update visits set tracer_bottles = 1 where tracer_gas and tracer_bottles = 0;
alter table jobs add column if not exists return_requested boolean not null default false;
-- 015 - tracer gas price per bottle can be set on the job sheet (null = the
-- rate card price). Invoice and the engineer's gas share follow it.
alter table visits add column if not exists tracer_price numeric;
-- 016 - a return visit is a request from the engineer; the office books it.
-- The requested slot lives here and the job has no scheduled date until the
-- office puts one on it (Assign / Reassign), which clears the request.
alter table jobs add column if not exists return_date date;
alter table jobs add column if not exists return_time text;
-- 017 - a mailbox per division (Gmail address + app password) for the emails
-- the platform sends: invoices, reports, reminders. Stored like the other
-- integrations: secret server-side only, the office sees "connected as".
alter table division_integrations drop constraint if exists division_integrations_provider_check;
alter table division_integrations add constraint division_integrations_provider_check
  check (provider in ('xero','ghl','stripe','whatsapp','email'));
insert into division_integrations (division_id, provider)
select d.id, 'email' from divisions d on conflict do nothing;

-- ── 018_ghl_invoices ─────────────────────────────────────────
-- 018: invoices raised in the app are mirrored into GHL Invoicing (the
-- customer gets GHL's own email/text with a Pay now link; GHL's paid status
-- flows back). These columns carry the GHL side.
alter table invoices add column if not exists ghl_invoice_id text;
alter table invoices add column if not exists ghl_invoice_number text;
alter table invoices add column if not exists ghl_sent_at timestamptz;
alter table invoices add column if not exists ghl_status text;
create index if not exists invoices_ghl on invoices (ghl_invoice_id) where ghl_invoice_id is not null;

-- 019_crew_pay.sql
-- 019: crew & pay. A person is paid a share of the day (engineers) or a flat
-- day rate (labourers - the rest of the labour charge stays with HUBB). The
-- day records which it was for the second person, and a pay item says which
-- kind it is.
alter table profiles add column if not exists pay_type text not null default 'share' check (pay_type in ('share','day_rate'));
alter table profiles add column if not exists day_rate numeric;
alter table visits   add column if not exists helper_pay_type text;
alter table visits   add column if not exists helper_day_rate numeric;
alter table pay_items add column if not exists kind text not null default 'share';

-- 020_pay_days.sql
-- 020: pay for a day that is not a job (training, yard, travel) - a pay item
-- with no job, added by the office, with a note saying what it was for.
alter table pay_items alter column job_id drop not null;
alter table pay_items add column if not exists note text;

-- ── 021 timesheets ──
-- 021: monthly timesheets. One per person per division per month, published
-- on the 1st (cron) or by the office, checked and edited by the office, sent
-- to the engineer to confirm. The rows are not stored here - they are the
-- month's time entries and non-job pay days, read live - only the status.
create table if not exists timesheets (
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references divisions(id),
  profile_id    uuid not null references profiles(id),
  month         date not null,                -- the 1st of the month it covers
  status        text not null default 'published' check (status in ('published','sent','confirmed','queried')),
  published_at  timestamptz default now(),
  sent_at       timestamptz,
  answered_at   timestamptz,
  engineer_note text,
  created_at    timestamptz default now(),
  unique (division_id, profile_id, month)
);
alter table timesheets enable row level security;
drop policy if exists "timesheets_select" on timesheets;
create policy "timesheets_select" on timesheets for select to authenticated
  using (profile_id = auth.uid() or is_division_staff(division_id));
-- writes go through the API (service role)

-- ── 022 crew split ──
-- 022: splitting a day between two people. The second person's share of the
-- gas pay (0-100, half each = 50), and who paid for each material so the
-- reimbursement goes to them.
alter table visits add column if not exists helper_gas_pct numeric not null default 0;
alter table materials add column if not exists paid_by uuid references profiles(id);

-- ── 023 works ──
-- 023: works management (Property Care). A job that is remedial works has an
-- owner in the office, a scope (the accepted quote's lines), a start date and
-- a number of days, a materials list with ordering status, and a percent
-- complete from the crew's daily logs. pc_job_id links it to the job in the
-- survey app it came from.
alter table jobs add column if not exists owner_id uuid references profiles(id);
alter table jobs add column if not exists works_days int not null default 1;
alter table jobs add column if not exists works_value numeric;
alter table jobs add column if not exists scope jsonb not null default '[]'::jsonb;
alter table jobs add column if not exists next_action text;
alter table jobs add column if not exists percent_complete int not null default 0;
alter table jobs add column if not exists pc_job_id text;
alter table jobs add column if not exists pc_quote_number text;
create unique index if not exists jobs_pc_job on jobs (pc_job_id) where pc_job_id is not null;
-- materials to order (status set) live alongside materials the crew bought (status null)
alter table materials add column if not exists status text check (status in ('to_order','ordered','delivered','on_site'));
alter table materials add column if not exists needed_by date;
alter table materials add column if not exists ordered_at timestamptz;
alter table materials add column if not exists ordered_by uuid references profiles(id);
alter table materials add column if not exists note text;
alter table visits add column if not exists percent_complete int;


-- ===== 024_surveys_section.sql =====
-- 024: the survey app moves in. These are the survey app's tables, recreated
-- here so the two apps share one database and one sign-in. Table names are
-- kept so the ported code runs unchanged, except two that clashed:
--   profiles  -> pc_profiles  (a view over the group's profiles + Property Care membership)
--   counters  -> pc_counters
--   settings  -> pc_settings  (plain rename, 'settings' is too generic)
-- Roles come from Property Care division membership; a group owner is 'owner'.

alter table profiles add column if not exists qualifications text;

create or replace function pc_division_id() returns uuid
language sql stable set search_path = public as $$
  select id from divisions where slug = 'property_care'
$$;

-- Old-app role helpers, re-based on division membership.
create or replace function auth_role() returns text
language sql security definer stable set search_path = public as $$
  select case
    when exists (select 1 from profiles where id = auth.uid() and is_group_owner) then 'owner'
    else (select role from division_members where profile_id = auth.uid() and division_id = pc_division_id())
  end
$$;
create or replace function is_staff() returns boolean
language sql security definer stable set search_path = public as $$
  select coalesce(auth_role() in ('admin','owner','manager'), false)
$$;

create or replace view pc_profiles with (security_invoker = true) as
  select p.id, p.full_name, p.email, p.phone, p.active, p.created_at, p.qualifications,
         case when p.is_group_owner then 'owner' else m.role end as role
  from profiles p
  left join division_members m on m.profile_id = p.id and m.division_id = pc_division_id()
  where p.is_group_owner or m.profile_id is not null;

-- ── Jobs, survey, photos ─────────────────────────────────────────────────
create table if not exists survey_jobs (
  id uuid primary key default gen_random_uuid(),
  job_number text unique not null,
  status text not null default 'booked'
    check (status in ('booked','in_progress','survey_complete','quote_pending_approval','quote_approved',
                      'quote_rejected','quote_sent','accepted','declined','cancelled')),
  assigned_surveyor_id uuid references profiles(id),
  created_by uuid references profiles(id),
  customer_name text not null,
  customer_email text not null default '',
  customer_phone text,
  property_address text not null,
  property_postcode text not null default '',
  property_type text, property_age text, tenure text,
  survey_date date, survey_time text, notes text,
  created_at timestamptz default now(), updated_at timestamptz default now(),
  ghl_contact_id text, ghl_opportunity_id text, ghl_appointment_id text,
  survey_unlocked boolean not null default false,
  practical_completion_date date, payment_received_at timestamptz,
  pipeline_stage text, pipeline_note text, works_booked_date date,
  survey_fee_link text, survey_fee_plink_id text, survey_fee_paid_at timestamptz, report_payment_requested_at timestamptz,
  xero_survey_invoice_id text, xero_survey_invoice_number text,
  xero_deposit_invoice_id text, xero_deposit_invoice_number text,
  xero_balance_invoice_id text, xero_balance_invoice_number text,
  deposit_pct numeric,
  deposit_stripe_link text, deposit_plink_id text, deposit_paid_at timestamptz,
  balance_stripe_link text, balance_plink_id text, balance_paid_at timestamptz,
  brain_context text, last_agent_run_at timestamptz,
  assigned_engineer_id uuid references profiles(id),
  works_start_date date, works_days int, works_status text,
  -- new: free survey (David) vs paid standard/advanced (Terry and co)
  survey_type text check (survey_type is null or survey_type in ('free','standard','advanced')),
  -- new: the works job on the group board this survey became
  group_job_id uuid references jobs(id)
);
create index if not exists survey_jobs_surveyor_idx on survey_jobs (assigned_surveyor_id, survey_date);
create index if not exists survey_jobs_stage_idx on survey_jobs (pipeline_stage);

create table if not exists survey_data (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade unique,
  surveyor_id uuid references profiles(id),
  damp_type text[], severity text check (severity is null or severity in ('minor','moderate','severe')),
  primary_cause text, summary_findings text, technical_findings text,
  room_readings jsonb default '[]', recommendations jsonb default '[]',
  surveyor_signature text, completed_at timestamptz, created_at timestamptz default now(),
  overall_condition text, previous_treatment boolean, previous_treatment_detail text, urgency text,
  last_step int default 1, externals jsonb, respiratory_concern boolean, respiratory_detail text, respiratory_count text,
  conclusion text, started_at timestamptz, works_duration text, video_sent_at timestamptz, materials jsonb,
  guarantee_exclusions jsonb not null default '[]'::jsonb, guarantee_exclusions_other text, guarantee_exclusions_completed_at timestamptz,
  owner_comments text, condition_on_day text, moisture_maps jsonb not null default '[]'::jsonb, video_path text,
  timber_visible text, timber_hidden text, timber_access text
);

create table if not exists survey_photos (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade,
  room_name text, photo_url text not null, caption text, uploaded_at timestamptz default now()
);
create index if not exists survey_photos_job_idx on survey_photos (job_id);

-- ── Quotes ───────────────────────────────────────────────────────────────
create table if not exists quotes (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade,
  quote_number text unique not null,
  label text,
  subtotal numeric, vat_rate numeric default 20, vat_amount numeric, total_inc_vat numeric,
  valid_days int default 30, valid_until date,
  submitted_for_approval_at timestamptz, submitted_by uuid references profiles(id),
  reviewed_by uuid references profiles(id), approved_at timestamptz, rejected_at timestamptz, rejection_reason text,
  sent_to_customer_at timestamptz, sent_by uuid references profiles(id),
  customer_response text check (customer_response is null or customer_response in ('accepted','declined')),
  customer_responded_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists quotes_job_idx on quotes (job_id);

create table if not exists quote_lines (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade,
  quote_id uuid references quotes(id) on delete cascade,
  sort_order int default 0,
  description text not null, specification text,
  quantity numeric default 1, unit text default 'item', unit_price numeric not null,
  total numeric generated always as (quantity * unit_price) stored,
  is_damp_proofing boolean not null default false,
  damp_work_type text check (damp_work_type is null or damp_work_type in
    ('chemical_dpc','timber_treatment','waterproof_render','structural_waterproofing','replastering')),
  is_ibg boolean not null default false,
  is_survey_credit boolean not null default false
);
create index if not exists quote_lines_quote_idx on quote_lines (quote_id);

create table if not exists pricing_templates (
  id uuid primary key default gen_random_uuid(),
  category text not null, description text not null, specification text,
  unit text default 'item', unit_price numeric, active boolean default true
);

-- ── Guarantees, settings, counters ───────────────────────────────────────
create table if not exists guarantees (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references survey_jobs(id),
  survey_id uuid not null references survey_data(id),
  quote_id uuid not null references quotes(id),
  certificate_number text unique not null,
  customer_name text not null, property_address text not null, defect_description text not null,
  legal_entity_name text not null, company_number text not null,
  guaranteed_items jsonb not null, excluded_items jsonb not null default '[]'::jsonb,
  guaranteed_value_ex_vat numeric(10,2) not null,
  manufacturer_guarantee_provider text, manufacturer_guarantee_ref text,
  exclusions jsonb not null default '[]'::jsonb, exclusions_other text, terms_version text not null,
  ibg_provider text, ibg_policy_number text, ibg_term_years int,
  commencement_date date not null, expiry_date date not null,
  status text not null default 'draft' check (status in ('draft','issued','void')),
  issued_at timestamptz, issued_by uuid references profiles(id), void_reason text, voided_at timestamptz,
  pdf_path text, transferred_to text, transferred_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists guarantees_job_idx on guarantees (job_id);

create or replace function guarantees_immutable() returns trigger language plpgsql as $$
begin
  if old.status = 'issued' then
    if new.certificate_number is distinct from old.certificate_number or new.customer_name is distinct from old.customer_name
    or new.property_address is distinct from old.property_address or new.defect_description is distinct from old.defect_description
    or new.legal_entity_name is distinct from old.legal_entity_name or new.company_number is distinct from old.company_number
    or new.guaranteed_items::text is distinct from old.guaranteed_items::text or new.excluded_items::text is distinct from old.excluded_items::text
    or new.guaranteed_value_ex_vat is distinct from old.guaranteed_value_ex_vat or new.exclusions::text is distinct from old.exclusions::text
    or new.exclusions_other is distinct from old.exclusions_other or new.terms_version is distinct from old.terms_version
    or new.commencement_date is distinct from old.commencement_date or new.expiry_date is distinct from old.expiry_date
    or new.job_id is distinct from old.job_id then
      raise exception 'Issued guarantee % is immutable and cannot be modified', old.certificate_number;
    end if;
  end if;
  new.updated_at = now();
  return new;
end $$;
drop trigger if exists guarantees_immutable_trg on guarantees;
create trigger guarantees_immutable_trg before update on guarantees for each row execute function guarantees_immutable();

create table if not exists pc_settings (
  id boolean primary key default true check (id),
  legal_entity_name text, company_number text, registered_office text, telephone text, email text,
  current_terms_version text, updated_at timestamptz not null default now()
);

create table if not exists pc_counters (name text primary key, value int not null default 0);

create or replace function next_certificate_number() returns text
language plpgsql security definer set search_path = public as $$
declare yr text := to_char(now() at time zone 'Europe/London', 'YYYY'); key text := 'guarantee_' || yr; n int;
begin
  insert into pc_counters (name, value) values (key, 0) on conflict (name) do nothing;
  update pc_counters set value = greatest(value, 299) + 1 where name = key returning value into n;
  return 'GTE-' || yr || '-' || lpad(n::text, 4, '0');
end $$;

create or replace function generate_quote_number() returns text
language plpgsql security definer set search_path = public as $$
declare n int; yr text := to_char(now(), 'YYYY');
begin
  select coalesce(max(substring(quote_number from '(\d+)$')::int), 0) + 1 into n from quotes where quote_number like 'QT-' || yr || '-%';
  return 'QT-' || yr || '-' || lpad(n::text, 4, '0');
end $$;

create or replace function generate_job_number() returns text
language plpgsql security definer set search_path = public as $$
declare n int; yr text := to_char(now(), 'YYYY');
begin
  select coalesce(max(substring(job_number from '(\d+)$')::int), 0) + 1 into n from survey_jobs where job_number like 'SRV-' || yr || '-%';
  return 'SRV-' || yr || '-' || lpad(n::text, 4, '0');
end $$;

-- ── Everything else the old app kept ─────────────────────────────────────
create table if not exists audit_log (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade, user_id uuid references profiles(id),
  action text not null, detail text, created_at timestamptz default now()
);
create index if not exists audit_log_job_idx on audit_log (job_id, created_at desc);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade, job_id uuid references survey_jobs(id) on delete cascade,
  type text not null, message text not null, read boolean default false, created_at timestamptz default now()
);
create index if not exists notifications_user_idx on notifications (user_id, read);

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade, endpoint text unique not null,
  subscription jsonb not null, created_at timestamptz default now()
);

create table if not exists app_integrations (
  provider text primary key, access_token text, refresh_token text, expires_at timestamptz,
  tenant_id text, tenant_name text, connected_by uuid references profiles(id),
  connected_at timestamptz default now(), updated_at timestamptz default now(), meta jsonb default '{}'::jsonb
);

create table if not exists brain_queue (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade,
  kind text not null, mode text not null default 'ai', status text not null default 'pending',
  draft_subject text, draft_body text, draft_to text, draft_cc text, draft_attach jsonb default '[]'::jsonb,
  reason text, inbound text, snooze_until timestamptz, created_at timestamptz default now(), updated_at timestamptz default now(),
  acted_by uuid references profiles(id), sent_at timestamptz, source_ts timestamptz, note text, channel text, reasoning text
);
create unique index if not exists brain_queue_active_uniq on brain_queue (job_id, kind) where status in ('pending','snoozed');

create table if not exists kb_entries (
  id uuid primary key default gen_random_uuid(),
  category text not null default 'faq', title text not null, content text not null, tags text[] default '{}',
  active boolean not null default true, pinned boolean not null default false, sort int default 0,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table if not exists agent_directives (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'rule' check (kind in ('rule','template','sop')),
  title text not null, content text not null, trigger text, tags text[] default '{}',
  active boolean not null default true, sort int default 0, created_at timestamptz default now(), updated_at timestamptz default now()
);
create table if not exists agent_sessions (
  key text primary key, messages jsonb not null default '[]', summary text, system_hash text, pending_action jsonb,
  turns int not null default 0, started_at timestamptz default now(), updated_at timestamptz default now()
);
create table if not exists agent_log (
  id uuid primary key default gen_random_uuid(), session_key text, channel text, user_text text, reply text,
  tool_calls jsonb default '[]', fast_path text, model text, iterations int, duration_ms int,
  input_tokens int, cached_tokens int, output_tokens int, error text, created_at timestamptz default now()
);
create table if not exists surveyor_calendar (
  id uuid primary key default gen_random_uuid(),
  surveyor_id uuid not null references profiles(id) on delete cascade,
  start_date date not null, end_date date not null, type text not null default 'time_off', note text,
  start_time time, end_time time, created_at timestamptz default now()
);
create table if not exists works_updates (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade, engineer_id uuid references profiles(id),
  note text, percent_complete int, photos jsonb, is_completion boolean default false, created_at timestamptz default now()
);

-- ── Helpers + notifications trigger ──────────────────────────────────────
create or replace function owns_job(p_job_id uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from survey_jobs where id = p_job_id and (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid()))
$$;

create or replace function notify_on_job_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (TG_OP = 'INSERT') then
    insert into notifications (user_id, job_id, type, message)
    select id, NEW.id, 'job_booked', 'New job booked: ' || NEW.customer_name
    from pc_profiles where role in ('admin','manager') and active is not false;
  elsif (TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status) then
    if NEW.status = 'quote_pending_approval' then
      insert into notifications (user_id, job_id, type, message)
      select id, NEW.id, 'quote_submitted', 'Quote awaiting approval: ' || NEW.customer_name
      from pc_profiles where role in ('admin','manager','owner') and active is not false;
    elsif NEW.status = 'quote_approved' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message) values (NEW.assigned_surveyor_id, NEW.id, 'quote_approved', 'Your quote was approved: ' || NEW.customer_name);
    elsif NEW.status = 'quote_rejected' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message) values (NEW.assigned_surveyor_id, NEW.id, 'quote_rejected', 'Your quote was rejected - please revise: ' || NEW.customer_name);
    elsif NEW.status = 'quote_sent' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message) values (NEW.assigned_surveyor_id, NEW.id, 'quote_sent', 'Quote sent to customer: ' || NEW.customer_name);
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists trg_notify_job_change on survey_jobs;
create trigger trg_notify_job_change after insert or update on survey_jobs for each row execute function notify_on_job_change();

-- ── Row-level security ───────────────────────────────────────────────────
alter table survey_jobs enable row level security;
alter table survey_data enable row level security;
alter table survey_photos enable row level security;
alter table quotes enable row level security;
alter table quote_lines enable row level security;
alter table pricing_templates enable row level security;
alter table guarantees enable row level security;
alter table pc_settings enable row level security;
alter table pc_counters enable row level security;
alter table audit_log enable row level security;
alter table notifications enable row level security;
alter table push_subscriptions enable row level security;
alter table app_integrations enable row level security;
alter table brain_queue enable row level security;
alter table kb_entries enable row level security;
alter table agent_directives enable row level security;
alter table agent_sessions enable row level security;
alter table agent_log enable row level security;
alter table surveyor_calendar enable row level security;
alter table works_updates enable row level security;

drop policy if exists jobs_select on survey_jobs;
create policy jobs_select on survey_jobs for select to authenticated using (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid() or is_staff());
drop policy if exists jobs_insert_staff on survey_jobs;
create policy jobs_insert_staff on survey_jobs for insert to authenticated with check (is_staff());
drop policy if exists jobs_update on survey_jobs;
create policy jobs_update on survey_jobs for update to authenticated using (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid() or is_staff());

drop policy if exists survey_data_all on survey_data;
create policy survey_data_all on survey_data for all to authenticated
  using (surveyor_id = auth.uid() or owns_job(job_id) or is_staff()) with check (surveyor_id = auth.uid() or owns_job(job_id) or is_staff());
drop policy if exists photos_all on survey_photos;
create policy photos_all on survey_photos for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());
drop policy if exists quotes_all on quotes;
create policy quotes_all on quotes for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());
drop policy if exists quote_lines_all on quote_lines;
create policy quote_lines_all on quote_lines for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());
drop policy if exists pricing_select on pricing_templates;
create policy pricing_select on pricing_templates for select to authenticated using (auth_role() is not null);
drop policy if exists pricing_staff_all on pricing_templates;
create policy pricing_staff_all on pricing_templates for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists guarantees_staff_all on guarantees;
create policy guarantees_staff_all on guarantees for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists settings_staff on pc_settings;
create policy settings_staff on pc_settings for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists audit_select_staff on audit_log;
create policy audit_select_staff on audit_log for select to authenticated using (is_staff() or owns_job(job_id));
drop policy if exists audit_insert on audit_log;
create policy audit_insert on audit_log for insert to authenticated with check (auth_role() is not null);
drop policy if exists notifications_own on notifications;
create policy notifications_own on notifications for all to authenticated using (user_id = auth.uid()) with check (auth_role() is not null);
drop policy if exists push_subs_own on push_subscriptions;
create policy push_subs_own on push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists brain_queue_staff on brain_queue;
create policy brain_queue_staff on brain_queue for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists kb_entries_staff on kb_entries;
create policy kb_entries_staff on kb_entries for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists agent_directives_staff on agent_directives;
create policy agent_directives_staff on agent_directives for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists agent_log_staff_read on agent_log;
create policy agent_log_staff_read on agent_log for select to authenticated using (is_staff());
drop policy if exists calendar_select on surveyor_calendar;
create policy calendar_select on surveyor_calendar for select to authenticated using (surveyor_id = auth.uid() or is_staff());
drop policy if exists calendar_write on surveyor_calendar;
create policy calendar_write on surveyor_calendar for all to authenticated using (surveyor_id = auth.uid() or is_staff()) with check (surveyor_id = auth.uid() or is_staff());
drop policy if exists works_updates_all on works_updates;
create policy works_updates_all on works_updates for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());
-- app_integrations, pc_counters, agent_sessions: no policies = service role only.

-- ── Storage: the survey app's bucket, same name so stored paths keep working ─
insert into storage.buckets (id, name, public) values ('survey-files', 'survey-files', false) on conflict (id) do nothing;

create or replace function storage_job_allowed(object_name text) returns boolean
language plpgsql security definer stable set search_path = public as $$
declare jid uuid;
begin
  begin jid := split_part(object_name, '/', 1)::uuid; exception when others then return is_staff(); end;
  return is_staff() or owns_job(jid);
end $$;
drop policy if exists survey_files_insert on storage.objects;
create policy survey_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'survey-files' and storage_job_allowed(name));
drop policy if exists survey_files_select on storage.objects;
create policy survey_files_select on storage.objects for select to authenticated using (bucket_id = 'survey-files' and storage_job_allowed(name));
drop policy if exists survey_files_update on storage.objects;
create policy survey_files_update on storage.objects for update to authenticated using (bucket_id = 'survey-files' and storage_job_allowed(name));
drop policy if exists survey_files_delete on storage.objects;
create policy survey_files_delete on storage.objects for delete to authenticated using (bucket_id = 'survey-files' and storage_job_allowed(name));


-- ===== 025_price_list_and_quotes_v2.sql =====
-- 025: price list + on-site quote generator (David's free surveys, and the
-- same tool for paid quotes). Extends the survey app's tables rather than
-- adding a second quote system. Money columns stay numeric pounds (284 live
-- lines and the old PDFs read them); the app computes in whole pence.

-- ── Categories ───────────────────────────────────────────────────────────
create table if not exists price_categories (
  slug text primary key, name text not null, sort int not null default 0, active boolean not null default true
);
insert into price_categories (slug, name, sort) values
  ('damp_proofing','Damp proofing',10), ('mould_treatment','Mould treatment',20), ('ventilation','Ventilation',30),
  ('timber','Timber',40), ('plastering','Plastering and making good',50), ('insulation','Insulation',60),
  ('external','External works',70), ('other','Other',80)
on conflict (slug) do nothing;
-- old slugs → new
update pricing_templates set category = 'mould_treatment' where category = 'mould_remediation';
update pricing_templates set category = 'other' where category = 'survey';
insert into price_categories (slug, name, sort) select distinct category, initcap(replace(category,'_',' ')), 90 from pricing_templates where category not in (select slug from price_categories) on conflict do nothing;
alter table pricing_templates drop constraint if exists pricing_templates_category_fkey;
alter table pricing_templates add constraint pricing_templates_category_fkey foreign key (category) references price_categories(slug) on update cascade;

-- ── Items: description = name on the quote, specification = plain-English line ─
alter table pricing_templates
  add column if not exists code text,
  add column if not exists min_charge numeric,
  add column if not exists vat_rate numeric not null default 20,
  add column if not exists included text,
  add column if not exists not_included text,
  add column if not exists guarantee text,
  add column if not exists notes text,
  add column if not exists sort int not null default 0,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now(),
  add column if not exists updated_by uuid references profiles(id);
create unique index if not exists pricing_templates_code_idx on pricing_templates (lower(code)) where code is not null and code <> '';
alter table pricing_templates drop constraint if exists pricing_templates_unit_check;
alter table pricing_templates add constraint pricing_templates_unit_check check (unit in ('each','item','m','m2','day','fixed','hr'));
update pricing_templates set unit = 'each' where unit = 'item';

-- Cost price lives in its own table: the database, not the screen, keeps it from surveyors.
create table if not exists price_item_costs (
  item_id uuid primary key references pricing_templates(id) on delete cascade,
  cost numeric, updated_at timestamptz default now(), updated_by uuid references profiles(id)
);
alter table price_item_costs enable row level security;
drop policy if exists price_costs_admin on price_item_costs;
create policy price_costs_admin on price_item_costs for all to authenticated
  using (auth_role() in ('admin','owner')) with check (auth_role() in ('admin','owner'));

-- Who changed what, when.
create table if not exists price_history (
  id uuid primary key default gen_random_uuid(),
  item_id uuid, table_name text not null, op text not null,
  changed_by uuid, changed_at timestamptz not null default now(),
  before jsonb, after jsonb
);
alter table price_history enable row level security;
drop policy if exists price_history_staff on price_history;
create policy price_history_staff on price_history for select to authenticated using (is_staff());
create or replace function price_audit() returns trigger language plpgsql security definer set search_path = public as $$
declare rec jsonb := case when TG_OP = 'DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
begin
  -- pricing_templates rows carry id; price_item_costs rows carry item_id
  insert into price_history (item_id, table_name, op, changed_by, before, after)
  values (coalesce((rec->>'id')::uuid, (rec->>'item_id')::uuid), TG_TABLE_NAME, TG_OP, auth.uid(),
          case when TG_OP = 'INSERT' then null else to_jsonb(OLD) end,
          case when TG_OP = 'DELETE' then null else to_jsonb(NEW) end);
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end $$;
drop trigger if exists pricing_templates_audit on pricing_templates;
create trigger pricing_templates_audit after insert or update or delete on pricing_templates for each row execute function price_audit();
drop trigger if exists price_item_costs_audit on price_item_costs;
create trigger price_item_costs_audit after insert or update or delete on price_item_costs for each row execute function price_audit();
create or replace function touch_price_item() returns trigger language plpgsql as $$
begin NEW.updated_at = now(); NEW.updated_by = coalesce(auth.uid(), NEW.updated_by); return NEW; end $$;
drop trigger if exists pricing_templates_touch on pricing_templates;
create trigger pricing_templates_touch before update on pricing_templates for each row execute function touch_price_item();

-- Price list: only admins/owners write; surveyors and managers read.
drop policy if exists pricing_staff_all on pricing_templates;
create policy pricing_admin_all on pricing_templates for all to authenticated
  using (auth_role() in ('admin','owner')) with check (auth_role() in ('admin','owner'));
alter table price_categories enable row level security;
drop policy if exists price_categories_read on price_categories;
create policy price_categories_read on price_categories for select to authenticated using (auth_role() is not null);
drop policy if exists price_categories_admin on price_categories;
create policy price_categories_admin on price_categories for all to authenticated
  using (auth_role() in ('admin','owner')) with check (auth_role() in ('admin','owner'));

-- ── Settings for the generator ───────────────────────────────────────────
alter table pc_settings
  add column if not exists quote_signoff_limit numeric,            -- inc VAT; null = every quote needs approval
  add column if not exists deposit_pct numeric not null default 20,
  add column if not exists quote_valid_days int not null default 30;
-- surveyors need to read the limit and deposit (not the company row's other fields... they are harmless)
drop policy if exists settings_read on pc_settings;
create policy settings_read on pc_settings for select to authenticated using (auth_role() is not null);

-- ── Quotes v2 columns ────────────────────────────────────────────────────
alter table quotes
  add column if not exists engine text not null default 'legacy' check (engine in ('legacy','v2')),
  add column if not exists status text not null default 'draft'
    check (status in ('draft','awaiting_approval','approved','sent','accepted','declined')),
  add column if not exists created_by uuid references profiles(id),
  add column if not exists deposit_pct numeric,
  add column if not exists deposit_amount numeric,
  add column if not exists needs_approval boolean not null default true,
  add column if not exists pdf_path text,
  add column if not exists updated_at timestamptz default now();

alter table quote_lines
  add column if not exists group_key text not null default 'cause' check (group_key in ('cause','making_good')),
  add column if not exists location text,
  add column if not exists note text,
  add column if not exists price_item_id uuid references pricing_templates(id),
  add column if not exists office_to_price boolean not null default false,
  add column if not exists min_charge numeric,
  add column if not exists vat_rate numeric,
  add column if not exists line_total numeric;

create table if not exists quote_line_photos (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references quote_lines(id) on delete cascade,
  job_id uuid not null references survey_jobs(id) on delete cascade,
  path text not null, caption text, created_at timestamptz default now()
);
alter table quote_line_photos enable row level security;
drop policy if exists quote_line_photos_all on quote_line_photos;
create policy quote_line_photos_all on quote_line_photos for all to authenticated
  using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());

-- Status is derived from the same timestamps the old builder writes, so both agree.
create or replace function quote_status_of(q quotes) returns text language sql immutable as $$
  select case
    when q.customer_response = 'accepted' then 'accepted'
    when q.customer_response = 'declined' then 'declined'
    when q.sent_to_customer_at is not null then 'sent'
    when q.approved_at is not null then 'approved'
    when q.submitted_for_approval_at is not null and q.rejected_at is null then 'awaiting_approval'
    else 'draft' end
$$;

-- The rules. Surveyors cannot touch prices, approve, or send what isn't ready.
create or replace function quotes_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare staff boolean := is_staff(); bad int;
begin
  NEW.updated_at = now();
  if TG_OP = 'INSERT' then NEW.created_by = coalesce(NEW.created_by, auth.uid()); end if;
  if not staff and auth.uid() is not null then
    if TG_OP = 'UPDATE' and (NEW.approved_at is distinct from OLD.approved_at or NEW.rejected_at is distinct from OLD.rejected_at
        or NEW.reviewed_by is distinct from OLD.reviewed_by or NEW.needs_approval is distinct from OLD.needs_approval) then
      raise exception 'Only the office can approve or reject a quote';
    end if;
  end if;
  if NEW.engine = 'v2' then
    -- needs_approval: over the sign-off limit, or no limit set
    select coalesce(NEW.total_inc_vat, 0) > coalesce((select quote_signoff_limit from pc_settings limit 1), -1) into NEW.needs_approval;
    if TG_OP = 'UPDATE' and NEW.sent_to_customer_at is not null and OLD.sent_to_customer_at is null then
      if NEW.needs_approval and NEW.approved_at is null then raise exception 'This quote needs office approval before it can be sent'; end if;
      select count(*) into bad from quote_lines where quote_id = NEW.id and (office_to_price or unit_price is null);
      if bad > 0 then raise exception 'Office to price: % line(s) still need a price', bad; end if;
      if NEW.valid_until is null then NEW.valid_until = current_date + coalesce(NEW.valid_days, 30); end if;
    end if;
  end if;
  NEW.status = quote_status_of(NEW);
  return NEW;
end $$;
drop trigger if exists quotes_guard_trg on quotes;
create trigger quotes_guard_trg before insert or update on quotes for each row execute function quotes_guard();

create or replace function quote_lines_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare item pricing_templates; q quotes; staff boolean := is_staff();
begin
  select * into q from quotes where id = NEW.quote_id;
  if q.engine = 'v2' then
    if q.sent_to_customer_at is not null and not staff then raise exception 'This quote has been sent and cannot be changed'; end if;
    if NEW.price_item_id is not null then
      select * into item from pricing_templates where id = NEW.price_item_id;
      if not staff then
        -- the price is the list price, full stop
        if item.unit_price is null then raise exception 'That item has no price yet - add it as Office to price'; end if;
        NEW.unit_price = item.unit_price; NEW.min_charge = item.min_charge; NEW.vat_rate = item.vat_rate;
        NEW.office_to_price = false;
      else
        NEW.unit_price = coalesce(NEW.unit_price, item.unit_price); NEW.min_charge = coalesce(NEW.min_charge, item.min_charge); NEW.vat_rate = coalesce(NEW.vat_rate, item.vat_rate);
      end if;
    elsif not staff then
      -- anything off the list is 'office to price' at £0 until an admin prices it
      if not NEW.office_to_price or coalesce(NEW.unit_price, 0) <> 0 then raise exception 'Items not on the price list must be added as Office to price'; end if;
    end if;
    if coalesce(NEW.quantity, 0) <= 0 then raise exception 'Quantity must be more than zero'; end if;
    if coalesce(NEW.unit_price, 0) < 0 and not staff then raise exception 'No discounts or negative lines'; end if;
    NEW.vat_rate = coalesce(NEW.vat_rate, 20);
    NEW.line_total = greatest(round(coalesce(NEW.quantity, 1) * coalesce(NEW.unit_price, 0), 2), coalesce(NEW.min_charge, 0));
  else
    NEW.line_total = round(coalesce(NEW.quantity, 1) * coalesce(NEW.unit_price, 0), 2);
  end if;
  return NEW;
end $$;
drop trigger if exists quote_lines_guard_trg on quote_lines;
create trigger quote_lines_guard_trg before insert or update on quote_lines for each row execute function quote_lines_guard();

-- Totals: for v2 quotes the database adds up the lines (VAT per line, rounded half up, in pence).
create or replace function quote_recalc(p_quote uuid) returns void language plpgsql security definer set search_path = public as $$
declare sub numeric; vat numeric; dep_pct numeric; q quotes;
begin
  select * into q from quotes where id = p_quote;
  if q.id is null or q.engine <> 'v2' then return; end if;
  select coalesce(sum(line_total), 0), coalesce(sum(round(line_total * coalesce(vat_rate, 20) / 100, 2)), 0) into sub, vat from quote_lines where quote_id = p_quote;
  dep_pct := coalesce(q.deposit_pct, (select deposit_pct from pc_settings limit 1), 20);
  update quotes set subtotal = sub, vat_amount = vat, total_inc_vat = sub + vat, deposit_pct = dep_pct,
    deposit_amount = round((sub + vat) * dep_pct / 100, 2) where id = p_quote;
end $$;
create or replace function quote_lines_recalc() returns trigger language plpgsql as $$
begin
  perform quote_recalc(coalesce(NEW.quote_id, OLD.quote_id));
  if TG_OP = 'DELETE' then return OLD; end if; return NEW;
end $$;
drop trigger if exists quote_lines_recalc_trg on quote_lines;
create trigger quote_lines_recalc_trg after insert or update or delete on quote_lines for each row execute function quote_lines_recalc();

-- Surveyors may now open quotes on their own jobs (the old policies already allow owns_job); the
-- guards above are what stop them changing prices. Nothing else to loosen.


-- ===== 026_surveyor_quotes.sql =====
-- 026: a surveyor can open a job for a customer they meet on site (a free
-- survey quoted in the home), assigned to themselves. Everything else about
-- what a surveyor may do to a quote is enforced by the 025 guards.
drop policy if exists jobs_insert_surveyor on survey_jobs;
create policy jobs_insert_surveyor on survey_jobs for insert to authenticated
  with check (assigned_surveyor_id = auth.uid() and auth_role() = 'surveyor');


-- ===== 027_round_prices.sql =====
-- 027: prices are pounds and pence. Round anything with more decimals at the
-- door, so the phone's preview (integer pence) and the database agree exactly.
create or replace function round_prices() returns trigger language plpgsql as $$
begin NEW.unit_price = round(NEW.unit_price, 2); NEW.min_charge = round(NEW.min_charge, 2); return NEW; end $$;
drop trigger if exists pricing_templates_round on pricing_templates;
create trigger pricing_templates_round before insert or update on pricing_templates for each row execute function round_prices();
drop trigger if exists quote_lines_round on quote_lines;
create trigger quote_lines_round before insert or update on quote_lines for each row execute function round_prices();
-- Trigger order is alphabetical: quote_lines_guard_trg runs before quote_lines_round, so the guard
-- copies the (already rounded) list price and the round trigger is a no-op for list items. For office
-- prices typed by hand it rounds before the total is recalculated (the recalc trigger is AFTER).


-- ===== 028_mirror_works_stage.sql =====
-- 028: works stages live on the works board only. When a works job moves, the
-- linked survey job's pipeline_stage follows, so the survey card can show
-- "Won - in works" without anyone dragging it in two places.
create or replace function mirror_works_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare stage text;
begin
  if NEW.pc_job_id is null then return NEW; end if;
  stage := case NEW.status
    when 'accepted' then 'accepted' when 'materials' then 'accepted'
    when 'works_booked' then 'works_booked'
    when 'in_progress' then 'works_in_progress' when 'snagging' then 'works_in_progress'
    when 'works_complete' then 'works_complete'
    when 'paid' then 'paid' when 'lost' then 'lost' else null end;
  if stage is null then return NEW; end if;
  update survey_jobs set pipeline_stage = stage,
    works_start_date = coalesce(NEW.scheduled_date, works_start_date),
    works_days = coalesce(NEW.works_days, works_days),
    works_booked_date = case when stage = 'works_booked' and works_booked_date is null then current_date else works_booked_date end,
    practical_completion_date = case when stage in ('works_complete','paid') and practical_completion_date is null then current_date else practical_completion_date end,
    payment_received_at = case when stage = 'paid' and payment_received_at is null then now() else payment_received_at end,
    group_job_id = NEW.id, updated_at = now()
  where id = NEW.pc_job_id;
  return NEW;
end $$;
drop trigger if exists jobs_mirror_works_stage on jobs;
create trigger jobs_mirror_works_stage after insert or update of status, scheduled_date, works_days on jobs for each row execute function mirror_works_stage();


-- ===== 029_survey_sheet_and_orders.sql =====
-- 029: the paper Survey Sheet and Order Form, in the app.
alter table survey_data add column if not exists sheet jsonb not null default '{}'::jsonb;   -- free survey sheet ticks and notes
alter table survey_data add column if not exists customer_signature text;                    -- data URL
alter table survey_jobs add column if not exists customer_type text;                          -- homeowner | landlord | tenant | other
alter table survey_jobs add column if not exists wall_type text;                              -- solid | cavity | timber_frame

create table if not exists quote_orders (
  quote_id uuid primary key references quotes(id) on delete cascade,
  job_id uuid not null references survey_jobs(id) on delete cascade,
  order_number text unique not null,
  customer_type text, works_address text,
  est_start date, est_days int,
  guarantee text[] not null default '{}',          -- 10yr | 20yr | ibg
  deposit_method text, deposit_paid numeric,       -- card | bank | cheque | cash
  discount numeric not null default 0, discount_reason text,
  start_early boolean not null default false, start_early_signed_at timestamptz,
  customer_signature text, customer_print_name text,
  surveyor_signature text, surveyor_print_name text,
  signed_at timestamptz, pdf_path text, notes text,
  created_by uuid references profiles(id), created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table quote_orders enable row level security;
drop policy if exists quote_orders_all on quote_orders;
create policy quote_orders_all on quote_orders for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());

-- No discounts from the surveyor's phone; only the office can enter one.
create or replace function quote_orders_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  NEW.updated_at = now();
  if TG_OP = 'INSERT' then NEW.created_by = coalesce(NEW.created_by, auth.uid()); end if;
  if coalesce(NEW.discount, 0) <> 0 and not is_staff() and auth.uid() is not null then raise exception 'Only the office can apply a discount'; end if;
  return NEW;
end $$;
drop trigger if exists quote_orders_guard_trg on quote_orders;
create trigger quote_orders_guard_trg before insert or update on quote_orders for each row execute function quote_orders_guard();

create or replace function next_order_number() returns text
language plpgsql security definer set search_path = public as $$
declare yr text := to_char(now() at time zone 'Europe/London', 'YYYY'); key text := 'order_' || yr; n int;
begin
  insert into pc_counters (name, value) values (key, 0) on conflict (name) do nothing;
  update pc_counters set value = greatest(value, 99) + 1 where name = key returning value into n;
  return 'ORD-' || yr || '-' || lpad(n::text, 4, '0');
end $$;


-- ===== 030_survey_fee_amount.sql =====
-- 030: the survey fee can be discounted per job. Null = the standard £399 ex VAT.
alter table survey_jobs add column if not exists survey_fee_ex_vat numeric;
alter table survey_jobs add column if not exists survey_fee_note text;


-- ===== 031_review_fixes.sql =====
-- 031: review fixes. Rotate GHL invoice payment checks; repair survey stages.
alter table invoices add column if not exists ghl_checked_at timestamptz;
-- Paid surveys completed in the app never advanced the pipeline stage: fix the ones stuck at Booked.
update survey_jobs set pipeline_stage = 'surveyed', updated_at = now()
 where status in ('survey_complete','quote_pending_approval','quote_approved','quote_rejected') and (pipeline_stage is null or pipeline_stage = 'booked');
update survey_jobs set pipeline_stage = 'quote_sent', updated_at = now() where status = 'quote_sent' and (pipeline_stage is null or pipeline_stage in ('booked','surveyed'));


-- ===== 032_todo_state.sql =====
-- 032: the To do list is computed from the data; this only remembers snoozes and
-- "done" marks against a stable item id (e.g. quote_chase:<quote id>).
create table if not exists todo_state (
  item_id text primary key,
  division_id uuid references divisions(id),
  snoozed_until date,
  done_at timestamptz,
  by_id uuid references profiles(id),
  note text,
  updated_at timestamptz not null default now()
);
alter table todo_state enable row level security;
drop policy if exists todo_state_office on todo_state;
create policy todo_state_office on todo_state for all to authenticated
  using (is_group_owner() or exists (select 1 from division_members m where m.profile_id = auth.uid() and m.division_id = todo_state.division_id and m.role in ('admin','manager')))
  with check (is_group_owner() or exists (select 1 from division_members m where m.profile_id = auth.uid() and m.division_id = todo_state.division_id and m.role in ('admin','manager')));


-- ===== 033_tasks.sql =====
-- 033: the To do list, by hand. A customer, a short problem, who is on it, when by.
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  division_id uuid not null references divisions(id),
  title text not null,                     -- the brief problem to be sorted
  customer_name text,
  job_kind text check (job_kind is null or job_kind in ('works','survey')),
  job_id uuid,                             -- jobs.id or survey_jobs.id depending on job_kind
  assigned_to uuid references profiles(id),
  due date,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references profiles(id)
);
create index if not exists tasks_open_idx on tasks (division_id, done_at, due);
alter table tasks enable row level security;
drop policy if exists tasks_office on tasks;
create policy tasks_office on tasks for all to authenticated
  using (is_group_owner() or exists (select 1 from division_members m where m.profile_id = auth.uid() and m.division_id = tasks.division_id and m.role in ('admin','manager')) or assigned_to = auth.uid())
  with check (is_group_owner() or exists (select 1 from division_members m where m.profile_id = auth.uid() and m.division_id = tasks.division_id and m.role in ('admin','manager')) or assigned_to = auth.uid());


-- ===== 034_price_sheet_model.sql =====
-- 034: the price list works like the surveyors' paper sheet.
--   PRICE covers a set quantity (covers_qty of the unit), then EACH EXTRA (extra_price) per unit over.
--   Items without covers_qty are plain per-unit (or fixed). LOWEST figures are office-only.
-- Money stays ex VAT in the database; the phone shows inc VAT like the sheet.
alter table pricing_templates
  add column if not exists covers_qty numeric,      -- e.g. 8 (metres), 1 (room), 10 (m²); null = per unit
  add column if not exists extra_price numeric,     -- ex VAT per unit over covers_qty
  add column if not exists sheet_note text;         -- small print under the name on the sheet
alter table price_item_costs
  add column if not exists floor_price numeric,     -- lowest price ex VAT (never shown to the customer)
  add column if not exists floor_extra numeric;     -- lowest each-extra ex VAT
alter table quote_lines
  add column if not exists covers_qty numeric,
  add column if not exists extra_price numeric;

create or replace function quote_lines_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare item pricing_templates; q quotes; staff boolean := is_staff();
begin
  select * into q from quotes where id = NEW.quote_id;
  if q.engine = 'v2' then
    if q.sent_to_customer_at is not null and not staff then raise exception 'This quote has been sent and cannot be changed'; end if;
    if NEW.price_item_id is not null then
      select * into item from pricing_templates where id = NEW.price_item_id;
      if not staff then
        if item.unit_price is null then raise exception 'That item has no price yet - add it as Office to price'; end if;
        NEW.unit_price = item.unit_price; NEW.min_charge = item.min_charge; NEW.vat_rate = item.vat_rate;
        NEW.covers_qty = item.covers_qty; NEW.extra_price = item.extra_price;
        NEW.office_to_price = false;
      else
        NEW.unit_price = coalesce(NEW.unit_price, item.unit_price); NEW.min_charge = coalesce(NEW.min_charge, item.min_charge); NEW.vat_rate = coalesce(NEW.vat_rate, item.vat_rate);
        NEW.covers_qty = coalesce(NEW.covers_qty, item.covers_qty); NEW.extra_price = coalesce(NEW.extra_price, item.extra_price);
      end if;
    elsif not staff then
      if not NEW.office_to_price or coalesce(NEW.unit_price, 0) <> 0 then raise exception 'Items not on the price list must be added as Office to price'; end if;
    end if;
    if coalesce(NEW.quantity, 0) <= 0 then raise exception 'Quantity must be more than zero'; end if;
    if coalesce(NEW.unit_price, 0) < 0 and not staff then raise exception 'No discounts or negative lines'; end if;
    NEW.vat_rate = coalesce(NEW.vat_rate, 20);
    if NEW.covers_qty is not null then
      -- the sheet's maths: the price covers covers_qty; every unit over adds extra_price
      NEW.line_total = round(coalesce(NEW.unit_price, 0) + greatest(0, coalesce(NEW.quantity, 1) - NEW.covers_qty) * coalesce(NEW.extra_price, 0), 2);
    else
      NEW.line_total = greatest(round(coalesce(NEW.quantity, 1) * coalesce(NEW.unit_price, 0), 2), coalesce(NEW.min_charge, 0));
    end if;
  else
    NEW.line_total = round(coalesce(NEW.quantity, 1) * coalesce(NEW.unit_price, 0), 2);
  end if;
  return NEW;
end $$;


-- ===== 035_close_stage.sql =====
-- 035: the Close stage. Every open quote carries a next action date; every
-- touch (call, WhatsApp, visit) is logged; a job closes as won, lost (with a
-- reason) or no works needed.
alter table survey_jobs
  add column if not exists close_next_at date,
  add column if not exists close_outcome text check (close_outcome is null or close_outcome in ('won','lost','no_works')),
  add column if not exists lost_reason text,
  add column if not exists last_touch_at timestamptz,
  add column if not exists touch_count int not null default 0;

create table if not exists job_touches (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references survey_jobs(id) on delete cascade,
  user_id uuid,
  channel text not null check (channel in ('call','whatsapp','sms','email','visit','note')),
  note text,
  next_at date,
  created_at timestamptz not null default now()
);
create index if not exists job_touches_job_idx on job_touches (job_id, created_at desc);
alter table job_touches enable row level security;
drop policy if exists touches_select on job_touches;
create policy touches_select on job_touches for select to authenticated using (is_staff() or owns_job(job_id));
drop policy if exists touches_insert on job_touches;
create policy touches_insert on job_touches for insert to authenticated with check (user_id = auth.uid() and (is_staff() or owns_job(job_id)));

create or replace function touch_rollup() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update survey_jobs set last_touch_at = NEW.created_at, touch_count = touch_count + 1,
    close_next_at = coalesce(NEW.next_at, close_next_at), updated_at = now()
  where id = NEW.job_id;
  return NEW;
end $$;
drop trigger if exists touch_rollup on job_touches;
create trigger touch_rollup after insert on job_touches for each row execute function touch_rollup();


-- ===== 036_quote_discount.sql =====
-- 036: a discount on the quote itself, with Lewis's say-so below the lowest price.
--   Surveyors can take a quote down to the sheet's LOWEST figures without asking.
--   Anything under that is a request: status 'pending' until Lewis approves or declines.
--   The quote cannot be sent while a request is pending or declined.
alter table quotes
  add column if not exists discount_ex_vat numeric not null default 0,
  add column if not exists discount_reason text,
  add column if not exists discount_status text check (discount_status is null or discount_status in ('ok','pending','approved','declined')),
  add column if not exists discount_requested_by uuid,
  add column if not exists discount_requested_at timestamptz,
  add column if not exists discount_decided_by uuid,
  add column if not exists discount_decided_at timestamptz,
  add column if not exists discount_note text;

-- Surveyors see the lowest prices (they are on the paper sheet they carry). Cost stays office-only.
create or replace view price_floors with (security_invoker = false) as
  select item_id, floor_price, floor_extra from price_item_costs;
grant select on price_floors to authenticated;

-- Totals: lines less the discount; VAT and deposit follow the net figure.
create or replace function quote_recalc(p_quote uuid) returns void language plpgsql security definer set search_path = public as $$
declare gross numeric; vat_gross numeric; net numeric; vat numeric; dep_pct numeric; q quotes;
begin
  select * into q from quotes where id = p_quote;
  if q.id is null or q.engine <> 'v2' then return; end if;
  select coalesce(sum(line_total), 0), coalesce(sum(round(line_total * coalesce(vat_rate, 20) / 100, 2)), 0) into gross, vat_gross from quote_lines where quote_id = p_quote;
  net := greatest(0, gross - coalesce(q.discount_ex_vat, 0));
  vat := case when gross > 0 then round(vat_gross * net / gross, 2) else 0 end;
  dep_pct := coalesce(q.deposit_pct, (select deposit_pct from pc_settings limit 1), 20);
  update quotes set subtotal = net, vat_amount = vat, total_inc_vat = net + vat, deposit_pct = dep_pct,
    deposit_amount = round((net + vat) * dep_pct / 100, 2) where id = p_quote;
end $$;

-- Guard: surveyors change the discount only through the server; a pending or declined request blocks sending.
create or replace function quotes_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare staff boolean := is_staff(); bad int;
begin
  NEW.updated_at = now();
  if TG_OP = 'INSERT' then NEW.created_by = coalesce(NEW.created_by, auth.uid()); end if;
  if not staff and auth.uid() is not null then
    if TG_OP = 'UPDATE' and (NEW.approved_at is distinct from OLD.approved_at or NEW.rejected_at is distinct from OLD.rejected_at
        or NEW.reviewed_by is distinct from OLD.reviewed_by or NEW.needs_approval is distinct from OLD.needs_approval) then
      raise exception 'Only the office can approve or reject a quote';
    end if;
    if TG_OP = 'UPDATE' and (NEW.discount_ex_vat is distinct from OLD.discount_ex_vat or NEW.discount_status is distinct from OLD.discount_status) then
      raise exception 'Discounts are applied from the quote''s Discount button';
    end if;
  end if;
  if NEW.engine = 'v2' then
    select coalesce(NEW.total_inc_vat, 0) > coalesce((select quote_signoff_limit from pc_settings limit 1), -1) into NEW.needs_approval;
    if TG_OP = 'UPDATE' and NEW.sent_to_customer_at is not null and OLD.sent_to_customer_at is null then
      if NEW.needs_approval and NEW.approved_at is null then raise exception 'This quote needs office approval before it can be sent'; end if;
      if NEW.discount_status = 'pending' then raise exception 'The discount is waiting for Lewis'; end if;
      if NEW.discount_status = 'declined' then raise exception 'Lewis declined that discount - change it before sending'; end if;
      select count(*) into bad from quote_lines where quote_id = NEW.id and (office_to_price or unit_price is null);
      if bad > 0 then raise exception 'Office to price: % line(s) still need a price', bad; end if;
      if NEW.valid_until is null then NEW.valid_until = current_date + coalesce(NEW.valid_days, 30); end if;
    end if;
  end if;
  NEW.status = quote_status_of(NEW);
  return NEW;
end $$;


-- ===== 037_pay_rules_and_handover.sql =====
-- 037: pay rules per surveyor (weekly rate, per paid survey, commission %) and the works handover checklist.
create table if not exists surveyor_pay_rules (
  profile_id uuid primary key,
  weekly_rate numeric not null default 0,
  per_survey numeric not null default 0,
  commission_pct numeric not null default 5,
  notes text,
  updated_at timestamptz not null default now()
);
alter table surveyor_pay_rules enable row level security;
drop policy if exists pay_rules_staff on surveyor_pay_rules;
create policy pay_rules_staff on surveyor_pay_rules for all to authenticated using (auth_role() in ('admin','owner')) with check (auth_role() in ('admin','owner'));
-- Starting rules: David £500 a week + 5%; paid-survey surveyors £150 a survey + 5%.
insert into surveyor_pay_rules (profile_id, weekly_rate, per_survey, commission_pct)
select id, case when email ilike 'david%' then 500 else 0 end, case when email ilike 'david%' then 0 else 150 end, 5
from pc_profiles where role = 'surveyor'
on conflict (profile_id) do nothing;

alter table jobs add column if not exists handover jsonb not null default '{}'::jsonb;


-- ===== 038_security_tightening.sql =====
-- 038: security tightening from the 29 Dec 2026 audit.
-- 1. A person may only change their own name, phone and last division. Pay, owner flag, active: admins only.
create or replace function profiles_self_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if is_group_owner() then return NEW; end if;
  -- division admins may manage people in their divisions (Team page); everyone else only their own harmless fields
  if exists (select 1 from division_members m where m.profile_id = NEW.id and is_division_admin(m.division_id)) and NEW.is_group_owner is not distinct from OLD.is_group_owner then return NEW; end if;
  if NEW.id <> auth.uid() then raise exception 'You can only edit your own profile'; end if;
  if NEW.is_group_owner is distinct from OLD.is_group_owner or NEW.active is distinct from OLD.active
     or NEW.pay_type is distinct from OLD.pay_type or NEW.day_rate is distinct from OLD.day_rate
     or NEW.email is distinct from OLD.email or NEW.field_role is distinct from OLD.field_role then
    raise exception 'Only an admin can change that';
  end if;
  return NEW;
end $$;
drop trigger if exists profiles_self_guard on profiles;
create trigger profiles_self_guard before update on profiles for each row when (auth.uid() is not null) execute function profiles_self_guard();

-- 2. Field staff can update their own job but not the money, stage, assignment or division columns.
drop policy if exists jobs_update on survey_jobs;
create policy jobs_update on survey_jobs for update to authenticated
  using (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid() or is_staff())
  with check (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid() or is_staff());
create or replace function survey_jobs_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_staff() then return NEW; end if;
  if NEW.assigned_surveyor_id is distinct from OLD.assigned_surveyor_id or NEW.assigned_engineer_id is distinct from OLD.assigned_engineer_id
     or NEW.payment_received_at is distinct from OLD.payment_received_at or NEW.deposit_paid_at is distinct from OLD.deposit_paid_at
     or NEW.survey_fee_ex_vat is distinct from OLD.survey_fee_ex_vat or NEW.survey_fee_paid_at is distinct from OLD.survey_fee_paid_at
     or NEW.close_outcome is distinct from OLD.close_outcome or NEW.lost_reason is distinct from OLD.lost_reason
     or NEW.group_job_id is distinct from OLD.group_job_id or NEW.ghl_contact_id is distinct from OLD.ghl_contact_id then
    raise exception 'That change is for the office';
  end if;
  -- a surveyor may move a job forward through survey stages only (booked → surveyed → quote_sent); won/lost go through the server
  if NEW.pipeline_stage is distinct from OLD.pipeline_stage and NEW.pipeline_stage not in ('booked','surveyed','quote_requested','quote_sent','report_sent') then
    raise exception 'That stage is set from the quote or by the office';
  end if;
  return NEW;
end $$;
drop trigger if exists survey_jobs_field_guard on survey_jobs;
create trigger survey_jobs_field_guard before update on survey_jobs for each row execute function survey_jobs_field_guard();

drop policy if exists jobs_update on jobs;
create policy jobs_update on jobs for update to authenticated
  using (is_division_staff(division_id) or assigned_to = auth.uid())
  with check (is_division_staff(division_id) or assigned_to = auth.uid());
create or replace function jobs_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(OLD.division_id) then return NEW; end if;
  if NEW.division_id is distinct from OLD.division_id or NEW.assigned_to is distinct from OLD.assigned_to or NEW.helper_id is distinct from OLD.helper_id
     or NEW.works_value is distinct from OLD.works_value or NEW.customer_name is distinct from OLD.customer_name
     or NEW.scheduled_date is distinct from OLD.scheduled_date or NEW.owner_id is distinct from OLD.owner_id then
    raise exception 'That change is for the office';
  end if;
  return NEW;
end $$;
drop trigger if exists jobs_field_guard on jobs;
create trigger jobs_field_guard before update on jobs for each row execute function jobs_field_guard();

-- 3. Engineers: invoices they raise stay 'raised' (never 'paid' from the phone); pay items only 'held' and only their own share rows for the visit.
create or replace function invoices_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(NEW.division_id) then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.status not in ('draft','raised') then raise exception 'Only the office can mark an invoice paid'; end if;
  if TG_OP = 'UPDATE' and (NEW.status is distinct from OLD.status and NEW.status not in ('draft','raised')) then raise exception 'Only the office can mark an invoice paid'; end if;
  if TG_OP = 'UPDATE' and OLD.status = 'paid' then raise exception 'A paid invoice cannot be changed'; end if;
  return NEW;
end $$;
drop trigger if exists invoices_field_guard on invoices;
create trigger invoices_field_guard before insert or update on invoices for each row execute function invoices_field_guard();
create or replace function pay_items_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(NEW.division_id) then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.status <> 'held' then raise exception 'Pay is released by the office or by payment'; end if;
  if TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status then raise exception 'Pay is released by the office or by payment'; end if;
  if TG_OP = 'UPDATE' and (NEW.total is distinct from OLD.total or NEW.profile_id is distinct from OLD.profile_id) then raise exception 'Pay amounts are set by the office'; end if;
  return NEW;
end $$;
drop trigger if exists pay_items_field_guard on pay_items;
create trigger pay_items_field_guard before insert or update on pay_items for each row execute function pay_items_field_guard();

-- 4. Notifications and audit rows: only for yourself from the browser; the server (service role) writes the rest.
drop policy if exists notifications_own on notifications;
create policy notifications_own on notifications for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists audit_insert on audit_log;
create policy audit_insert on audit_log for insert to authenticated with check (auth_role() is not null and (user_id is null or user_id = auth.uid()));

-- 5. Nothing for anonymous visitors: views, number generators, floors.
revoke all on price_floors from anon, public;
revoke all on division_integration_status from anon, public;
revoke all on pc_profiles from anon, public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('next_number','next_order_number','next_certificate_number','generate_job_number','generate_quote_number','quote_recalc')
  loop execute format('revoke execute on function %s from anon, public', f.sig); end loop;
end $$;


-- ===== 039_field_payment_allowance.sql =====
-- 039: engineers can still take a card-machine payment on site. That is the one way a non-office
-- user may mark an invoice paid, and their held pay may move to due only once that invoice is paid.
create or replace function invoices_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(NEW.division_id) then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.status not in ('draft','raised') then raise exception 'Only the office can mark an invoice paid'; end if;
  if TG_OP = 'UPDATE' and OLD.status = 'paid' then raise exception 'A paid invoice cannot be changed'; end if;
  if TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status and NEW.status not in ('draft','raised') then
    if not (NEW.status = 'paid' and NEW.paid_via = 'card_machine' and assigned_to_me(NEW.job_id)) then raise exception 'Only the office can mark an invoice paid (card machine payments excepted)'; end if;
  end if;
  if TG_OP = 'UPDATE' and (NEW.total is distinct from OLD.total or NEW.subtotal is distinct from OLD.subtotal) and OLD.status <> 'draft' then raise exception 'Invoice amounts are set by the office once raised'; end if;
  return NEW;
end $$;
create or replace function pay_items_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(NEW.division_id) then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.status <> 'held' then raise exception 'Pay is released by the office or by payment'; end if;
  if TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status then
    if not (OLD.status = 'held' and NEW.status = 'due' and exists (select 1 from invoices i where i.job_id = NEW.job_id and i.status = 'paid' and (NEW.visit_id is null or i.visit_id is null or i.visit_id = NEW.visit_id))) then
      raise exception 'Pay is released by the office or by payment';
    end if;
  end if;
  if TG_OP = 'UPDATE' and (NEW.total is distinct from OLD.total or NEW.profile_id is distinct from OLD.profile_id) then raise exception 'Pay amounts are set by the office'; end if;
  return NEW;
end $$;


-- ===== 040_pay_privacy.sql =====
-- 040: pay rates are not for colleagues' eyes.
--   profiles: everyone may read name/contact/role columns; pay_type and day_rate only through
--   profiles_pay (owner and division staff) or helper_pay() (a lead engineer pricing a helper's day).
revoke select on profiles from authenticated;
grant select (id, full_name, email, phone, active, created_at, is_group_owner, last_division_id, qualifications) on profiles to authenticated;
grant update (full_name, phone, last_division_id) on profiles to authenticated;
-- the owner/admin Team page edits other columns through the server (update-user.js, service role)

create or replace view profiles_pay with (security_invoker = false) as
  select p.id, p.pay_type, p.day_rate from profiles p
  where is_group_owner() or exists (select 1 from division_members m where m.profile_id = p.id and is_division_staff(m.division_id));
grant select on profiles_pay to authenticated;
revoke all on profiles_pay from anon, public;

create or replace function helper_pay(p_profile uuid) returns table (pay_type text, day_rate numeric)
language sql security definer stable set search_path = public as $$
  select p.pay_type, p.day_rate from profiles p where p.id = p_profile and (
    is_group_owner()
    or exists (select 1 from division_members m where m.profile_id = p.id and is_division_staff(m.division_id))
    or exists (select 1 from jobs j where j.assigned_to = auth.uid() and (j.helper_id = p_profile or exists (select 1 from visits v where v.job_id = j.id and v.helper_id = p_profile)))
  );
$$;
revoke execute on function helper_pay(uuid) from anon, public;
grant execute on function helper_pay(uuid) to authenticated;

-- ───────── 041_fix_works_mirror_cast.sql ─────────
-- 041: mirror_works_stage compared survey_jobs.id (uuid) with jobs.pc_job_id (text)
-- and raised "operator does not exist: uuid = text" on every insert or status change
-- of a works job linked to a survey. Since 028 (29 Dec) that blocked Won -> works job
-- and any move on the Remedial works board. Cast the link.
create or replace function mirror_works_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare stage text; target uuid;
begin
  if NEW.pc_job_id is null then return NEW; end if;
  begin target := NEW.pc_job_id::uuid; exception when others then return NEW; end;
  stage := case NEW.status
    when 'accepted' then 'accepted' when 'materials' then 'accepted'
    when 'works_booked' then 'works_booked'
    when 'in_progress' then 'works_in_progress' when 'snagging' then 'works_in_progress'
    when 'works_complete' then 'works_complete'
    when 'paid' then 'paid' when 'lost' then 'lost' else null end;
  if stage is null then return NEW; end if;
  update survey_jobs set pipeline_stage = stage,
    works_start_date = coalesce(NEW.scheduled_date, works_start_date),
    works_days = coalesce(NEW.works_days, works_days),
    works_booked_date = case when stage = 'works_booked' and works_booked_date is null then current_date else works_booked_date end,
    practical_completion_date = case when stage in ('works_complete','paid') and practical_completion_date is null then current_date else practical_completion_date end,
    payment_received_at = case when stage = 'paid' and payment_received_at is null then now() else payment_received_at end,
    group_job_id = NEW.id, updated_at = now()
  where id = target;
  return NEW;
end $$;
