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
