-- Migration 30: per-surveyor qualifications
-- Each surveyor's own accreditation is printed on their survey reports
-- (Surveyor Declaration block). Previously this was a single hardcoded
-- "Elmhurst Damp & Mould Assessor" line shown on every report regardless
-- of who carried out the survey.

alter table profiles add column if not exists qualifications text;

-- Terry Webb — PCA Certificated Surveyor in Timber & Dampness in Buildings
update profiles
set qualifications = 'PCA Certificated Surveyor in Timber & Dampness in Buildings (CSTDB)'
where full_name ilike '%terry%' and role in ('surveyor','admin','owner','manager');
