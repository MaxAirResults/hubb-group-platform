-- ════════════════════════════════════════════════════════════════
-- Storage access policies for the "survey-files" bucket.
-- Run AFTER you have created the bucket in:
--   Supabase Dashboard → Storage → New bucket → name: survey-files
--   (leave it PRIVATE — files are reached via signed URLs)
-- Then paste this into SQL Editor and Run.
-- ════════════════════════════════════════════════════════════════

-- Any signed-in user can upload to the survey-files bucket.
create policy "survey_files_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'survey-files');

-- Any signed-in user can read objects in the bucket.
create policy "survey_files_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'survey-files');

-- Any signed-in user can update/delete (e.g. replace or remove a photo).
create policy "survey_files_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'survey-files');
create policy "survey_files_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'survey-files');
