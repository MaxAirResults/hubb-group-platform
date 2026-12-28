-- ════════════════════════════════════════════════════════════════
-- 003 - Per-division integrations (Xero, GHL, Stripe, WhatsApp)
-- Credentials live PER DIVISION in the database, never in env. The table is
-- service-role only (RLS on, no policies) - exactly how app_integrations
-- works in hubb-survey-platform, keyed (division, provider) instead of
-- just provider. The browser gets only the status view.
-- ════════════════════════════════════════════════════════════════

create table division_integrations (
  division_id    uuid not null references divisions(id) on delete cascade,
  provider       text not null check (provider in ('xero','ghl','stripe','whatsapp')),
  -- OAuth (Xero): rotating refresh token; tenant = the org
  access_token   text,
  refresh_token  text,
  expires_at     timestamptz,
  -- Static secrets (GHL PIT token, Stripe secret key, webhook secrets)
  secret         text,
  external_id    text,                   -- Xero tenant id / GHL location id / Stripe account id
  external_name  text,                   -- shown to the office: 'HUBB Group Maintenance Ltd'
  config         jsonb not null default '{}',  -- calendars, pipeline + stage ids, Xero account codes…
  connected_by   uuid references profiles(id),
  connected_at   timestamptz,
  updated_at     timestamptz default now(),
  primary key (division_id, provider)
);
alter table division_integrations enable row level security;
-- No policies on purpose: only the service role (server functions) reads this.

-- What the office is allowed to see: connected or not, and the account name.
create view division_integration_status with (security_invoker = false) as
  select division_id, provider,
         (coalesce(access_token, secret) is not null) as connected,
         external_name, expires_at, updated_at
  from division_integrations;
grant select on division_integration_status to authenticated;

-- One empty slot per provider per division, so the Integrations page always
-- has four rows to show.
insert into division_integrations (division_id, provider)
select d.id, p.provider from divisions d cross join (values ('xero'),('ghl'),('stripe'),('whatsapp')) as p(provider)
on conflict do nothing;

-- Xero OAuth *app* credentials (client id/secret/redirect) stay in env: one
-- Xero app connects to many orgs. What's per division is the tenant + tokens.
