-- 007 - Notes. On a job, or on a customer (follows them onto every job).
-- visibility: 'office' = office only, engineers never see it (enforced here,
-- not just in the app); 'shared' = office and the engineer on the job.
-- customer_key = the normalised phone or email the app matches customers on.
create table notes (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references divisions(id),
  job_id       uuid references jobs(id) on delete cascade,
  customer_key text,
  author_id    uuid references profiles(id),
  visibility   text not null default 'office' check (visibility in ('office','shared')),
  body         text not null,
  at           timestamptz default now()
);
create index notes_job on notes (job_id, at desc);
create index notes_customer on notes (division_id, customer_key, at desc);
alter table notes enable row level security;

-- Office sees everything in the division. An engineer sees only shared notes,
-- and only on jobs assigned to them.
create policy "notes_select" on notes for select to authenticated
  using (is_division_staff(division_id)
      or (visibility = 'shared' and job_id is not null and assigned_to_me(job_id)));
-- Office writes either kind; an engineer can only write shared notes on their own job.
create policy "notes_insert" on notes for insert to authenticated
  with check (author_id = auth.uid() and (
      is_division_staff(division_id)
      or (visibility = 'shared' and job_id is not null and assigned_to_me(job_id))));
create policy "notes_delete" on notes for delete to authenticated
  using (author_id = auth.uid() or is_division_staff(division_id));
