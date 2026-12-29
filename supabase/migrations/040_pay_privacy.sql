-- 040: pay rates are not for colleagues' eyes.
--   profiles: everyone may read name/contact/role columns; pay_type and day_rate only through
--   profiles_pay (owner and division staff) or helper_pay() (a lead engineer pricing a helper's day).
revoke select on profiles from authenticated;
grant select (id, full_name, email, phone, active, created_at, is_group_owner, last_division_id, qualifications) on profiles to authenticated;
grant update (full_name, phone, last_division_id) on profiles to authenticated;
-- the owner/admin Team page edits other columns through the server (update-user.js, service role)

create or replace view profiles_pay with (security_invoker = false) as
  select p.id, p.pay_type, p.day_rate from profiles p
  where is_group_owner() or exists (select 1 from division_members m where m.profile_id = p.id and is_division_staff(m.division_id));
grant select on profiles_pay to authenticated;
revoke all on profiles_pay from anon, public;

create or replace function helper_pay(p_profile uuid) returns table (pay_type text, day_rate numeric)
language sql security definer stable set search_path = public as $$
  select p.pay_type, p.day_rate from profiles p where p.id = p_profile and (
    is_group_owner()
    or exists (select 1 from division_members m where m.profile_id = p.id and is_division_staff(m.division_id))
    or exists (select 1 from jobs j where j.assigned_to = auth.uid() and (j.helper_id = p_profile or exists (select 1 from visits v where v.job_id = j.id and v.helper_id = p_profile)))
  );
$$;
revoke execute on function helper_pay(uuid) from anon, public;
grant execute on function helper_pay(uuid) to authenticated;
