-- Migration 15: multiple quotes per job
--
-- Until now a job could hold exactly one quote (quotes.job_id was UNIQUE, and
-- quote_lines were filed under the job). This lets a single job hold several
-- independent quotes — e.g. one per flat for the same customer.
--
-- Quote lines are now grouped by their quote (quote_id). We KEEP quote_lines.job_id
-- populated as well: row-level security ownership checks and a couple of existing
-- reads still lean on it, and keeping it avoids any silent breakage. quote_id is
-- simply the new, finer grouping key.

-- 1. Add the grouping key.
alter table quote_lines
  add column if not exists quote_id uuid references quotes(id) on delete cascade;

-- 2. Backfill: every existing line belongs to its job's single existing quote.
update quote_lines ql
set quote_id = q.id
from quotes q
where q.job_id = ql.job_id
  and ql.quote_id is null;

-- 3. Allow more than one quote per job. Drop the UNIQUE on job_id by lookup so
--    it works regardless of the constraint's actual name.
do $$
declare c text;
begin
  select con.conname into c
  from pg_constraint con
  where con.conrelid = 'quotes'::regclass
    and con.contype = 'u'
    and con.conkey = array[
      (select attnum from pg_attribute
       where attrelid = 'quotes'::regclass and attname = 'job_id')
    ];
  if c is not null then
    execute format('alter table quotes drop constraint %I', c);
  end if;
end $$;

-- 4. Optional friendly label to tell quotes apart on the office job page
--    (e.g. "Flat 1", "Ground floor"). Free text, nullable.
alter table quotes
  add column if not exists label text;

-- Helpful index for loading a quote's lines.
create index if not exists quote_lines_quote_id_idx on quote_lines(quote_id);
