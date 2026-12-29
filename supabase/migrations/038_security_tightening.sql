-- 038: security tightening from the 29 Dec 2026 audit.
-- 1. A person may only change their own name, phone and last division. Pay, owner flag, active: admins only.
create or replace function profiles_self_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if is_group_owner() then return NEW; end if;
  -- division admins may manage people in their divisions (Team page); everyone else only their own harmless fields
  if exists (select 1 from division_members m where m.profile_id = NEW.id and is_division_admin(m.division_id)) and NEW.is_group_owner is not distinct from OLD.is_group_owner then return NEW; end if;
  if NEW.id <> auth.uid() then raise exception 'You can only edit your own profile'; end if;
  if NEW.is_group_owner is distinct from OLD.is_group_owner or NEW.active is distinct from OLD.active
     or NEW.pay_type is distinct from OLD.pay_type or NEW.day_rate is distinct from OLD.day_rate
     or NEW.email is distinct from OLD.email or NEW.field_role is distinct from OLD.field_role then
    raise exception 'Only an admin can change that';
  end if;
  return NEW;
end $$;
drop trigger if exists profiles_self_guard on profiles;
create trigger profiles_self_guard before update on profiles for each row when (auth.uid() is not null) execute function profiles_self_guard();

-- 2. Field staff can update their own job but not the money, stage, assignment or division columns.
drop policy if exists jobs_update on survey_jobs;
create policy jobs_update on survey_jobs for update to authenticated
  using (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid() or is_staff())
  with check (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid() or is_staff());
create or replace function survey_jobs_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_staff() then return NEW; end if;
  if NEW.assigned_surveyor_id is distinct from OLD.assigned_surveyor_id or NEW.assigned_engineer_id is distinct from OLD.assigned_engineer_id
     or NEW.payment_received_at is distinct from OLD.payment_received_at or NEW.deposit_paid_at is distinct from OLD.deposit_paid_at
     or NEW.survey_fee_ex_vat is distinct from OLD.survey_fee_ex_vat or NEW.survey_fee_paid_at is distinct from OLD.survey_fee_paid_at
     or NEW.close_outcome is distinct from OLD.close_outcome or NEW.lost_reason is distinct from OLD.lost_reason
     or NEW.group_job_id is distinct from OLD.group_job_id or NEW.ghl_contact_id is distinct from OLD.ghl_contact_id then
    raise exception 'That change is for the office';
  end if;
  -- a surveyor may move a job forward through survey stages only (booked → surveyed → quote_sent); won/lost go through the server
  if NEW.pipeline_stage is distinct from OLD.pipeline_stage and NEW.pipeline_stage not in ('booked','surveyed','quote_requested','quote_sent','report_sent') then
    raise exception 'That stage is set from the quote or by the office';
  end if;
  return NEW;
end $$;
drop trigger if exists survey_jobs_field_guard on survey_jobs;
create trigger survey_jobs_field_guard before update on survey_jobs for each row execute function survey_jobs_field_guard();

drop policy if exists jobs_update on jobs;
create policy jobs_update on jobs for update to authenticated
  using (is_division_staff(division_id) or assigned_to = auth.uid())
  with check (is_division_staff(division_id) or assigned_to = auth.uid());
create or replace function jobs_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(OLD.division_id) then return NEW; end if;
  if NEW.division_id is distinct from OLD.division_id or NEW.assigned_to is distinct from OLD.assigned_to or NEW.helper_id is distinct from OLD.helper_id
     or NEW.works_value is distinct from OLD.works_value or NEW.customer_name is distinct from OLD.customer_name
     or NEW.scheduled_date is distinct from OLD.scheduled_date or NEW.owner_id is distinct from OLD.owner_id then
    raise exception 'That change is for the office';
  end if;
  return NEW;
end $$;
drop trigger if exists jobs_field_guard on jobs;
create trigger jobs_field_guard before update on jobs for each row execute function jobs_field_guard();

-- 3. Engineers: invoices they raise stay 'raised' (never 'paid' from the phone); pay items only 'held' and only their own share rows for the visit.
create or replace function invoices_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(NEW.division_id) then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.status not in ('draft','raised') then raise exception 'Only the office can mark an invoice paid'; end if;
  if TG_OP = 'UPDATE' and (NEW.status is distinct from OLD.status and NEW.status not in ('draft','raised')) then raise exception 'Only the office can mark an invoice paid'; end if;
  if TG_OP = 'UPDATE' and OLD.status = 'paid' then raise exception 'A paid invoice cannot be changed'; end if;
  return NEW;
end $$;
drop trigger if exists invoices_field_guard on invoices;
create trigger invoices_field_guard before insert or update on invoices for each row execute function invoices_field_guard();
create or replace function pay_items_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(NEW.division_id) then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.status <> 'held' then raise exception 'Pay is released by the office or by payment'; end if;
  if TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status then raise exception 'Pay is released by the office or by payment'; end if;
  if TG_OP = 'UPDATE' and (NEW.total is distinct from OLD.total or NEW.profile_id is distinct from OLD.profile_id) then raise exception 'Pay amounts are set by the office'; end if;
  return NEW;
end $$;
drop trigger if exists pay_items_field_guard on pay_items;
create trigger pay_items_field_guard before insert or update on pay_items for each row execute function pay_items_field_guard();

-- 4. Notifications and audit rows: only for yourself from the browser; the server (service role) writes the rest.
drop policy if exists notifications_own on notifications;
create policy notifications_own on notifications for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists audit_insert on audit_log;
create policy audit_insert on audit_log for insert to authenticated with check (auth_role() is not null and (user_id is null or user_id = auth.uid()));

-- 5. Nothing for anonymous visitors: views, number generators, floors.
revoke all on price_floors from anon, public;
revoke all on division_integration_status from anon, public;
revoke all on pc_profiles from anon, public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('next_number','next_order_number','next_certificate_number','generate_job_number','generate_quote_number','quote_recalc')
  loop execute format('revoke execute on function %s from anon, public', f.sig); end loop;
end $$;
