-- 020: pay for a day that is not a job (training, yard, travel) - a pay item
-- with no job, added by the office, with a note saying what it was for.
alter table pay_items alter column job_id drop not null;
alter table pay_items add column if not exists note text;
