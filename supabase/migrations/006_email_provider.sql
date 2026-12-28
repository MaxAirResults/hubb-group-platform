-- 006 - allow an 'email' integration slot per division (mailbox + app password)
alter table division_integrations drop constraint if exists division_integrations_provider_check;
alter table division_integrations add constraint division_integrations_provider_check
  check (provider in ('xero','ghl','stripe','whatsapp','email'));
