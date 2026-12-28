-- Migration 24: standing context/instructions per contact for the Brain
--
-- A living note about each contact ("landlord, quote sent, unlikely to proceed",
-- "insurance job, route everything via the insurer", "prefers a phone call").
-- The Brain reads it on every draft for that job, and the team keeps it current,
-- so the contact's real situation is always reflected.

alter table survey_jobs
  add column if not exists brain_context text;
