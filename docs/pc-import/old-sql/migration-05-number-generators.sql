-- ════════════════════════════════════════════════════════════════
-- Migration 05 — fix quote/job number generators.
-- The originals counted rows under the caller's row-level security, so a
-- surveyor (who can't see other jobs' quotes) got count 0 and generated a
-- number that already existed. Now SECURITY DEFINER (sees all rows) and based
-- on the highest existing number for the year, so numbers never collide.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

create or replace function generate_quote_number()
returns text language plpgsql security definer set search_path = public as $$
declare n int; yr text := to_char(now(), 'YYYY');
begin
  select coalesce(max(substring(quote_number from '(\d+)$')::int), 0) + 1 into n
  from quotes where quote_number like 'QT-' || yr || '-%';
  return 'QT-' || yr || '-' || lpad(n::text, 4, '0');
end $$;

create or replace function generate_job_number()
returns text language plpgsql security definer set search_path = public as $$
declare n int; yr text := to_char(now(), 'YYYY');
begin
  select coalesce(max(substring(job_number from '(\d+)$')::int), 0) + 1 into n
  from survey_jobs where job_number like 'SRV-' || yr || '-%';
  return 'SRV-' || yr || '-' || lpad(n::text, 4, '0');
end $$;
