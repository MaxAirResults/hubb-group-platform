-- ════════════════════════════════════════════════════════════════
-- Migration 28 — Agent instructions (rules, templates, SOPs).
-- The place Max trains the agent without code: standing RULES it always
-- follows, a TEMPLATE library of reusable messages, and SOP playbooks it
-- follows for specific situations. Rules are injected into the agent's prompt;
-- templates + SOPs are looked up by the agent when relevant.
-- Separate from kb_entries (which holds FACTS). Idempotent.
-- ════════════════════════════════════════════════════════════════

create table if not exists agent_directives (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'rule'    -- rule | template | sop
              check (kind in ('rule', 'template', 'sop')),
  title       text not null,                  -- rule summary / template name / SOP name
  content     text not null,                  -- the instruction / template body / the steps
  trigger     text,                           -- SOPs/templates: when to use it (shown to the agent)
  tags        text[] default '{}',
  active      boolean not null default true,
  sort        int default 0,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

create index if not exists agent_directives_kind_idx on agent_directives (kind);
create index if not exists agent_directives_active_idx on agent_directives (active);

alter table agent_directives enable row level security;

drop policy if exists agent_directives_staff_read on agent_directives;
create policy agent_directives_staff_read on agent_directives
  for select to authenticated using (is_staff());
drop policy if exists agent_directives_staff_write on agent_directives;
create policy agent_directives_staff_write on agent_directives
  for all to authenticated using (is_staff()) with check (is_staff());
