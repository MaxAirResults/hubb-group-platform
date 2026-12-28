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
