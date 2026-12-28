-- 026: a surveyor can open a job for a customer they meet on site (a free
-- survey quoted in the home), assigned to themselves. Everything else about
-- what a surveyor may do to a quote is enforced by the 025 guards.
drop policy if exists jobs_insert_surveyor on survey_jobs;
create policy jobs_insert_surveyor on survey_jobs for insert to authenticated
  with check (assigned_surveyor_id = auth.uid() and auth_role() = 'surveyor');
