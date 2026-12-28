-- ════════════════════════════════════════════════════════════════
-- Migration 06 — allow updating survey photos (captions).
-- survey_photos had select/insert/delete policies but no UPDATE, so photo
-- description edits were silently blocked by row-level security.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

drop policy if exists "photos_update" on survey_photos;
create policy "photos_update" on survey_photos
  for update to authenticated
  using (owns_job(job_id) or is_staff());
