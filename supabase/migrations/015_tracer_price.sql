-- 015 - tracer gas price per bottle can be set on the job sheet (null = the
-- rate card price). Invoice and the engineer's gas share follow it.
alter table visits add column if not exists tracer_price numeric;
