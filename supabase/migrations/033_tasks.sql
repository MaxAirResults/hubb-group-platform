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
