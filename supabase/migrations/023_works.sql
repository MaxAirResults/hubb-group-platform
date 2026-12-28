-- 023: works management (Property Care). A job that is remedial works has an
-- owner in the office, a scope (the accepted quote's lines), a start date and
-- a number of days, a materials list with ordering status, and a percent
-- complete from the crew's daily logs. pc_job_id links it to the job in the
-- survey app it came from.
alter table jobs add column if not exists owner_id uuid references profiles(id);
alter table jobs add column if not exists works_days int not null default 1;
alter table jobs add column if not exists works_value numeric;
alter table jobs add column if not exists scope jsonb not null default '[]'::jsonb;
alter table jobs add column if not exists next_action text;
alter table jobs add column if not exists percent_complete int not null default 0;
alter table jobs add column if not exists pc_job_id text;
alter table jobs add column if not exists pc_quote_number text;
create unique index if not exists jobs_pc_job on jobs (pc_job_id) where pc_job_id is not null;
-- materials to order (status set) live alongside materials the crew bought (status null)
alter table materials add column if not exists status text check (status in ('to_order','ordered','delivered','on_site'));
alter table materials add column if not exists needed_by date;
alter table materials add column if not exists ordered_at timestamptz;
alter table materials add column if not exists ordered_by uuid references profiles(id);
alter table materials add column if not exists note text;
alter table visits add column if not exists percent_complete int;
