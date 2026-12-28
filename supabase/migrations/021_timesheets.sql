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
