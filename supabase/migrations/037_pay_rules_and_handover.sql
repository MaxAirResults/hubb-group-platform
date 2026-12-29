-- 037: pay rules per surveyor (weekly rate, per paid survey, commission %) and the works handover checklist.
create table if not exists surveyor_pay_rules (
  profile_id uuid primary key,
  weekly_rate numeric not null default 0,
  per_survey numeric not null default 0,
  commission_pct numeric not null default 5,
  notes text,
  updated_at timestamptz not null default now()
);
alter table surveyor_pay_rules enable row level security;
drop policy if exists pay_rules_staff on surveyor_pay_rules;
create policy pay_rules_staff on surveyor_pay_rules for all to authenticated using (auth_role() in ('admin','owner')) with check (auth_role() in ('admin','owner'));
-- Starting rules: David £500 a week + 5%; paid-survey surveyors £150 a survey + 5%.
insert into surveyor_pay_rules (profile_id, weekly_rate, per_survey, commission_pct)
select id, case when email ilike 'david%' then 500 else 0 end, case when email ilike 'david%' then 0 else 150 end, 5
from pc_profiles where role = 'surveyor'
on conflict (profile_id) do nothing;

alter table jobs add column if not exists handover jsonb not null default '{}'::jsonb;
