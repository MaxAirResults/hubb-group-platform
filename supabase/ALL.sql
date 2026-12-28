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
