-- ════════════════════════════════════════════════════════════════
-- Migration 29 — Assistant memory + activity log.
-- agent_sessions: the assistant's persisted conversation (full Anthropic
--   message history incl. tool calls/results), one row per session key
--   ('owner' = Max, shared across WhatsApp and the web chat), plus the
--   PENDING ACTION awaiting his confirmation (so "yes" means exactly one thing).
-- agent_log: one row per turn — what was asked, what tools ran, what was
--   replied, how long it took, cache hit. Feeds the Agent Log page and lets us
--   measure speed. Idempotent.
-- ════════════════════════════════════════════════════════════════

create table if not exists agent_sessions (
  key             text primary key,            -- 'owner' | 'eval:<id>' …
  messages        jsonb not null default '[]', -- Anthropic messages[] (append-only within a session)
  summary         text,                        -- carried over when a session is compacted/reset
  system_hash     text,                        -- hash of the frozen system prompt this history was built on
  pending_action  jsonb,                       -- { tool, input, summary, created_at } or null
  turns           int not null default 0,
  started_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

create table if not exists agent_log (
  id            uuid primary key default gen_random_uuid(),
  session_key   text,
  channel       text,                          -- whatsapp | web | eval
  user_text     text,
  reply         text,
  tool_calls    jsonb default '[]',            -- [{ name, input, ok, ms }]
  fast_path     text,                          -- which no-LLM shortcut answered, if any
  model         text,
  iterations    int,
  duration_ms   int,
  input_tokens  int,
  cached_tokens int,
  output_tokens int,
  error         text,
  created_at    timestamptz default now()
);

create index if not exists agent_log_created_idx on agent_log (created_at desc);

alter table agent_sessions enable row level security;
alter table agent_log enable row level security;

-- Service role (the API) does all writes. Staff may read the log in the app.
drop policy if exists agent_log_staff_read on agent_log;
create policy agent_log_staff_read on agent_log
  for select to authenticated using (is_staff());
