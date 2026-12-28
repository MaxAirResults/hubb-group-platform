-- ════════════════════════════════════════════════════════════════
-- 004 - Storage: one private bucket, division-scoped paths
-- Create the bucket first: Storage → New bucket → "hubb-files" (private).
-- Objects live at  <division_id>/<job_id>/<file>  so the first two path
-- segments are the access check.
-- ════════════════════════════════════════════════════════════════

create or replace function storage_allowed(object_name text)
returns boolean language plpgsql security definer stable set search_path = public as $$
declare div uuid; jid uuid;
begin
  begin
    div := split_part(object_name, '/', 1)::uuid;
    jid := split_part(object_name, '/', 2)::uuid;
  exception when others then
    return is_group_owner();
  end;
  return is_division_staff(div) or (job_division(jid) = div and assigned_to_me(jid));
end;
$$;

create policy "hubb_files_select" on storage.objects for select to authenticated
  using (bucket_id = 'hubb-files' and storage_allowed(name));
create policy "hubb_files_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'hubb-files' and storage_allowed(name));
create policy "hubb_files_update" on storage.objects for update to authenticated
  using (bucket_id = 'hubb-files' and storage_allowed(name));
create policy "hubb_files_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hubb-files' and storage_allowed(name));
