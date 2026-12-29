-- 031: review fixes. Rotate GHL invoice payment checks; repair survey stages.
alter table invoices add column if not exists ghl_checked_at timestamptz;
-- Paid surveys completed in the app never advanced the pipeline stage: fix the ones stuck at Booked.
update survey_jobs set pipeline_stage = 'surveyed', updated_at = now()
 where status in ('survey_complete','quote_pending_approval','quote_approved','quote_rejected') and (pipeline_stage is null or pipeline_stage = 'booked');
update survey_jobs set pipeline_stage = 'quote_sent', updated_at = now() where status = 'quote_sent' and (pipeline_stage is null or pipeline_stage in ('booked','surveyed'));
