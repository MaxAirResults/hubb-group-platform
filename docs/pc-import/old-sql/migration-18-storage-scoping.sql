-- Migration 18: scope the survey-files storage bucket to job ownership
--
-- SECURITY FIX. The original storage policies (supabase/storage.sql) gate only on
-- bucket_id, so ANY authenticated user (every surveyor) can read/update/DELETE
-- EVERY object in the bucket — all customers' reports, quotes, guarantee
-- certificates and photos. Files live under "<jobId>/...", so we restrict access
-- to the job's assigned surveyor (owns_job) or office staff (is_staff).
--
-- Server functions use the service-role key and bypass RLS, so report release,
-- signed URLs generated server-side, etc. are unaffected.

-- Helper: is the caller allowed to touch this storage object? First path segment
-- is the job id. Non-UUID paths fall back to staff-only (defensive).
create or replace function storage_job_allowed(object_name text)
returns boolean language plpgsql security definer stable
set search_path = public as $$
declare jid uuid;
begin
  begin
    jid := split_part(object_name, '/', 1)::uuid;
  exception when others then
    return is_staff();
  end;
  return is_staff() or owns_job(jid);
end;
$$;

-- Replace the bucket-wide policies with ownership-scoped ones.
drop policy if exists "survey_files_insert" on storage.objects;
drop policy if exists "survey_files_select" on storage.objects;
drop policy if exists "survey_files_update" on storage.objects;
drop policy if exists "survey_files_delete" on storage.objects;

create policy "survey_files_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'survey-files' and storage_job_allowed(name));

create policy "survey_files_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'survey-files' and storage_job_allowed(name));

create policy "survey_files_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'survey-files' and storage_job_allowed(name));

create policy "survey_files_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'survey-files' and storage_job_allowed(name));
