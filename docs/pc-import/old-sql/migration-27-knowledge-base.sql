-- ════════════════════════════════════════════════════════════════
-- Migration 27 — Knowledge base.
-- A single store of facts the AI agent + drafting prompts draw on so answers
-- and messages are consistent and correct: pricing, guarantees, services,
-- company details, policies, FAQs. The office edits these in the app; the
-- agent reads them (service role) and can be pointed at them by category/tag.
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

create table if not exists kb_entries (
  id          uuid primary key default gen_random_uuid(),
  category    text not null default 'faq',   -- pricing | guarantee | service | company | policy | faq
  title       text not null,                 -- short label / the question
  content     text not null,                 -- the fact / answer, in plain English
  tags        text[] default '{}',           -- optional keywords for lookup
  active      boolean not null default true, -- false = retired, kept for history
  pinned      boolean not null default false,-- always include in the agent's core facts
  sort        int default 0,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

create index if not exists kb_entries_category_idx on kb_entries (category);
create index if not exists kb_entries_active_idx on kb_entries (active);

alter table kb_entries enable row level security;

-- Office staff read + manage; the agent/seed use the service role (bypasses RLS).
drop policy if exists kb_entries_staff_read on kb_entries;
create policy kb_entries_staff_read on kb_entries
  for select to authenticated using (is_staff());
drop policy if exists kb_entries_staff_write on kb_entries;
create policy kb_entries_staff_write on kb_entries
  for all to authenticated using (is_staff()) with check (is_staff());
