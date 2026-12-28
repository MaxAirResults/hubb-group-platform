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
