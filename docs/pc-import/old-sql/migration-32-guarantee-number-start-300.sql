-- Migration 32: start guarantee certificate numbers at 300 (every year).
--
-- The original next_certificate_number() reset to 0001 at the start of each
-- calendar year. Max wants certificate numbers to begin at 300 (matching how
-- quote numbers work) so the business never issues low, "new-looking" numbers.
--
-- Fix: floor the counter at 299 before incrementing, so the first number of any
-- year is 0300 and it never falls below 300. greatest(value, 299) + 1 is
-- idempotent-safe: a year already past 300 simply continues (e.g. 300 -> 301).

create or replace function next_certificate_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  yr  text := to_char(now() at time zone 'Europe/London', 'YYYY');
  key text := 'guarantee_' || yr;
  n   integer;
begin
  insert into counters (name, value) values (key, 0)
    on conflict (name) do nothing;
  -- UPDATE ... RETURNING locks the counter row → safe under concurrent issue.
  -- greatest(value, 299) floors every year's first issue at 300.
  update counters set value = greatest(value, 299) + 1 where name = key returning value into n;
  return 'GTE-' || yr || '-' || lpad(n::text, 4, '0');
end;
$$;
