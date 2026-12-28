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
