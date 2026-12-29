-- 032: the To do list is computed from the data; this only remembers snoozes and
-- "done" marks against a stable item id (e.g. quote_chase:<quote id>).
create table if not exists todo_state (
  item_id text primary key,
  division_id uuid references divisions(id),
  snoozed_until date,
  done_at timestamptz,
  by_id uuid references profiles(id),
  note text,
  updated_at timestamptz not null default now()
);
alter table todo_state enable row level security;
drop policy if exists todo_state_office on todo_state;
create policy todo_state_office on todo_state for all to authenticated
  using (is_group_owner() or exists (select 1 from division_members m where m.profile_id = auth.uid() and m.division_id = todo_state.division_id and m.role in ('admin','manager')))
  with check (is_group_owner() or exists (select 1 from division_members m where m.profile_id = auth.uid() and m.division_id = todo_state.division_id and m.role in ('admin','manager')));
