-- 017 - a mailbox per division (Gmail address + app password) for the emails
-- the platform sends: invoices, reports, reminders. Stored like the other
-- integrations: secret server-side only, the office sees "connected as".
alter table division_integrations drop constraint if exists division_integrations_provider_check;
alter table division_integrations add constraint division_integrations_provider_check
  check (provider in ('xero','ghl','stripe','whatsapp','email'));
insert into division_integrations (division_id, provider)
select d.id, 'email' from divisions d on conflict do nothing;
