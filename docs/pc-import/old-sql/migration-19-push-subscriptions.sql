-- Migration 19: web-push subscriptions (phone/desktop push notifications)
--
-- Stores each device's Web Push subscription so the server can push alerts (and
-- later the Brain's "approve this" items) to a user's phone. One row per device
-- endpoint; a user can have several (phone + laptop). Server (service role)
-- reads all to send; each user manages only their own.

create table if not exists push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references profiles(id) on delete cascade,
  endpoint     text unique not null,
  subscription jsonb not null,
  created_at   timestamptz default now()
);
create index if not exists push_subs_user_idx on push_subscriptions (user_id);

alter table push_subscriptions enable row level security;

drop policy if exists "push_subs_own" on push_subscriptions;
create policy "push_subs_own" on push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
