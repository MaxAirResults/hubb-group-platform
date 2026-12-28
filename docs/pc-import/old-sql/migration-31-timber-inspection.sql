-- Migration 31: timber inspection fields on the survey
-- A PCA timber & damp surveyor must record the condition of visible timbers,
-- comment on concealed/hidden timbers, and note what access was or wasn't
-- possible. These print as a "Timber Inspection" section in the survey report.

alter table survey_data
  add column if not exists timber_visible text,
  add column if not exists timber_hidden text,
  add column if not exists timber_access text;
