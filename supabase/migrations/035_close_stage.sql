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
