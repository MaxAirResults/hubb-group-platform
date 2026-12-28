-- 016 - a return visit is a request from the engineer; the office books it.
-- The requested slot lives here and the job has no scheduled date until the
-- office puts one on it (Assign / Reassign), which clears the request.
alter table jobs add column if not exists return_date date;
alter table jobs add column if not exists return_time text;
