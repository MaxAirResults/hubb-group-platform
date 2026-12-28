-- Migration 21: the Brain approval queue
--
-- The scheduler (api/cron-brain) works out what each job needs next, pre-drafts
-- the message in HUBB's voice, and writes it here as a PENDING item. The office
-- reviews, edits and approves (one tap sends); or snoozes / dismisses. This is a
-- SHARED, persistent queue (replaces the per-browser localStorage snooze/dismiss),
-- so the whole team sees one synced list and nothing is double-handled.

create table if not exists brain_queue (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid references survey_jobs(id) on delete cascade,
  kind          text not null,                 -- action kind (quote_followup, review_request, reply, …)
  mode          text not null default 'ai',    -- ai | endpoint | task
  status        text not null default 'pending', -- pending | sent | dismissed | snoozed
  draft_subject text,
  draft_body    text,
  draft_to      text,
  draft_cc      text,
  draft_attach  jsonb default '[]'::jsonb,
  reason        text,                           -- human-readable why this surfaced
  inbound       text,                           -- the customer's message, for 'reply' items
  snooze_until  timestamptz,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now(),
  acted_by      uuid references profiles(id),
  sent_at       timestamptz
);
create index if not exists brain_queue_status_idx on brain_queue (status, created_at desc);
-- At most one active (pending/snoozed) item per job+kind, so the scheduler never
-- double-queues the same nudge.
create unique index if not exists brain_queue_active_uniq
  on brain_queue (job_id, kind) where status in ('pending', 'snoozed');

alter table brain_queue enable row level security;

-- Office staff read + update (approve / snooze / dismiss). Inserts come from the
-- scheduler using the service role (bypasses RLS).
drop policy if exists brain_queue_staff_read on brain_queue;
create policy brain_queue_staff_read on brain_queue
  for select to authenticated using (is_staff());
drop policy if exists brain_queue_staff_update on brain_queue;
create policy brain_queue_staff_update on brain_queue
  for update to authenticated using (is_staff()) with check (is_staff());
