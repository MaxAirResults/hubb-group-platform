-- ════════════════════════════════════════════════════════════════
-- 001 - Divisions, profiles, membership, RLS helpers
-- HUBB Group operations platform. Run in Supabase → SQL Editor, in order.
-- Pattern follows hubb-survey-platform (SECURITY DEFINER helpers so policies
-- never recurse), extended so EVERY business row belongs to a division.
-- ════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ── Divisions ───────────────────────────────────────────────────
-- One row per team (Leak Detection, Property Care, later Drainage…). Each
-- has its own legal entity, numbering, billing model and pay rules.
create table divisions (
  id                        uuid primary key default gen_random_uuid(),
  slug                      text unique not null,          -- 'leak_detection'
  name                      text not null,                 -- 'Leak Detection'
  legal_entity              text not null,                 -- 'HUBB Group Maintenance Ltd'
  accent                    text not null default '#f5c518',
  vat_rate                  numeric not null default 20,
  active                    boolean not null default true,
  job_prefix                text not null,                 -- 'LD' → LD-2026-0001
  field_role                text not null default 'engineer' check (field_role in ('engineer','surveyor')),
  field_label               text not null default 'Engineer',
  report_label              text not null default 'Report',
  billing                   text not null default 'time_and_materials' check (billing in ('time_and_materials','quote')),
  -- Customer invoice: materials go on at cost + this
  materials_markup_pct      numeric,                       -- Leak: 45
  -- Engineer pay = share of what was invoiced on the job
  pay_labour_share_pct      numeric,                       -- Leak: 45
  pay_gas_share_pct         numeric,                       -- Leak: 50
  pay_materials_reimburse_pct numeric default 100,
  pay_materials_cap         numeric,                       -- most reimbursed on one job (TBC)
  created_at                timestamptz default now()
);

-- ── Profiles (extends auth.users) ───────────────────────────────
-- No role here: roles are per division (division_members). The one global
-- flag is is_group_owner - sees and manages every division.
create table profiles (
  id              uuid primary key references auth.users on delete cascade,
  full_name       text not null,
  email           text not null,
  phone           text,
  is_group_owner  boolean not null default false,
  active          boolean not null default true,
  last_division_id uuid references divisions(id),
  created_at      timestamptz default now()
);

-- ── Membership: the security boundary ───────────────────────────
-- One row per (division, person). This is what RLS reads.
create table division_members (
  division_id  uuid not null references divisions(id) on delete cascade,
  profile_id   uuid not null references profiles(id) on delete cascade,
  role         text not null check (role in ('admin','manager','engineer','surveyor')),
  created_at   timestamptz default now(),
  primary key (division_id, profile_id)
);

-- ── Helpers (SECURITY DEFINER: evaluated without RLS, no recursion) ──
create or replace function is_group_owner()
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce((select is_group_owner from profiles where id = auth.uid()), false);
$$;

create or replace function in_division(p_division uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select is_group_owner() or exists (
    select 1 from division_members where division_id = p_division and profile_id = auth.uid());
$$;

-- Role in a division. Group owner is admin everywhere.
create or replace function division_role(p_division uuid)
returns text language sql security definer stable set search_path = public as $$
  select case when is_group_owner() then 'admin'
    else (select role from division_members where division_id = p_division and profile_id = auth.uid()) end;
$$;

create or replace function is_division_staff(p_division uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select division_role(p_division) in ('admin','manager');
$$;

create or replace function is_division_admin(p_division uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select division_role(p_division) = 'admin';
$$;

create or replace function my_division_ids()
returns setof uuid language sql security definer stable set search_path = public as $$
  select case when is_group_owner() then id else null end from divisions
  union
  select division_id from division_members where profile_id = auth.uid();
$$;

-- ── RLS ─────────────────────────────────────────────────────────
alter table divisions        enable row level security;
alter table profiles         enable row level security;
alter table division_members enable row level security;

-- divisions: you see the ones you belong to; only the group owner edits.
create policy "divisions_select" on divisions for select to authenticated
  using (in_division(id));
create policy "divisions_owner_all" on divisions for all to authenticated
  using (is_group_owner()) with check (is_group_owner());

-- profiles: names are visible to anyone who shares a division with you;
-- you manage your own row; division admins and the owner manage members.
create policy "profiles_select" on profiles for select to authenticated
  using (id = auth.uid() or is_group_owner() or exists (
    select 1 from division_members m where m.profile_id = profiles.id
      and m.division_id in (select my_division_ids())));
create policy "profiles_update_self" on profiles for update to authenticated
  using (id = auth.uid());
create policy "profiles_owner_all" on profiles for all to authenticated
  using (is_group_owner()) with check (is_group_owner());

-- division_members: visible within the division; admins of that division
-- (or the owner) add and remove.
create policy "members_select" on division_members for select to authenticated
  using (in_division(division_id));
create policy "members_admin_all" on division_members for all to authenticated
  using (is_division_admin(division_id)) with check (is_division_admin(division_id));

-- ── Seed the two divisions ──────────────────────────────────────
insert into divisions (slug, name, legal_entity, accent, job_prefix, field_role, field_label, report_label, billing,
  materials_markup_pct, pay_labour_share_pct, pay_gas_share_pct, pay_materials_reimburse_pct, pay_materials_cap) values
('leak_detection', 'Leak Detection', 'HUBB Group Maintenance Ltd', '#22d3ee', 'LD', 'engineer', 'Engineer',
  'Leak Detection Report', 'time_and_materials', 45, 45, 50, 100, null),
('property_care', 'Property Care', 'HUBB Group Property Care Ltd', '#f5c518', 'PC', 'surveyor', 'Surveyor',
  'Damp & Mould Survey', 'quote', null, null, null, 100, null);
