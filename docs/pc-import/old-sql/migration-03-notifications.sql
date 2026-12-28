-- ════════════════════════════════════════════════════════════════
-- Migration 03 — in-app notifications + user active flag.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

-- Active flag so managers can deactivate users (login blocked in the app).
alter table profiles add column if not exists active boolean default true;

-- Notifications
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id),   -- recipient
  job_id uuid references survey_jobs(id),
  type text not null,
  message text not null,
  read boolean default false,
  created_at timestamptz default now()
);
create index if not exists notifications_user_idx on notifications (user_id, read);

alter table notifications enable row level security;

drop policy if exists "notifications_select_own" on notifications;
create policy "notifications_select_own" on notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "notifications_update_own" on notifications;
create policy "notifications_update_own" on notifications
  for update to authenticated using (user_id = auth.uid());

-- Inserts come from the trigger (SECURITY DEFINER), but allow staff too.
drop policy if exists "notifications_insert" on notifications;
create policy "notifications_insert" on notifications
  for insert to authenticated with check (true);

-- ── Auto-create notifications on job status changes ──────────────
create or replace function notify_on_job_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (TG_OP = 'INSERT') then
    insert into notifications (user_id, job_id, type, message)
    select id, NEW.id, 'job_booked', 'New job booked: ' || NEW.customer_name
    from profiles where role in ('admin','manager') and active is not false;

  elsif (TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status) then
    if NEW.status = 'quote_pending_approval' then
      insert into notifications (user_id, job_id, type, message)
      select id, NEW.id, 'quote_submitted', 'Quote awaiting approval: ' || NEW.customer_name
      from profiles where role in ('admin','manager','owner') and active is not false;

    elsif NEW.status = 'quote_approved' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message)
      values (NEW.assigned_surveyor_id, NEW.id, 'quote_approved', 'Your quote was approved: ' || NEW.customer_name);

    elsif NEW.status = 'quote_rejected' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message)
      values (NEW.assigned_surveyor_id, NEW.id, 'quote_rejected', 'Your quote was rejected — please revise: ' || NEW.customer_name);

    elsif NEW.status = 'quote_sent' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message)
      values (NEW.assigned_surveyor_id, NEW.id, 'quote_sent', 'Quote sent to customer: ' || NEW.customer_name);
    end if;
  end if;
  return NEW;
end $$;

drop trigger if exists trg_notify_job_change on survey_jobs;
create trigger trg_notify_job_change
  after insert or update on survey_jobs
  for each row execute function notify_on_job_change();
