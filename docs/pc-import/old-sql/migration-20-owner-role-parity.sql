-- Migration 20: give `owner` the same management rights as `manager`
--
-- The business owners (Max, Lewis) have role `owner`, but two RLS policies gated
-- management on role = 'manager' only, so owners could not manage users/profiles
-- or edit pricing at the database level. is_staff() already means
-- admin/owner/manager, so switch these to is_staff() for consistency with the
-- rest of the schema (settings, survey_jobs, etc. already use is_staff()).

drop policy if exists "profiles_manager_all" on profiles;
create policy "profiles_manager_all" on profiles
  for all to authenticated
  using (is_staff()) with check (is_staff());

drop policy if exists "pricing_manager_all" on pricing_templates;
create policy "pricing_manager_all" on pricing_templates
  for all to authenticated
  using (is_staff()) with check (is_staff());
