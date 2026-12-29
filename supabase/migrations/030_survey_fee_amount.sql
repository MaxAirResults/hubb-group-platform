-- 030: the survey fee can be discounted per job. Null = the standard £399 ex VAT.
alter table survey_jobs add column if not exists survey_fee_ex_vat numeric;
alter table survey_jobs add column if not exists survey_fee_note text;
