-- ════════════════════════════════════════════════════════════════
-- 005 - Messages log, document/template settings, auto-profiles,
--       and the policies the engineer's submit needs until the
--       server-side submit function exists.
-- ════════════════════════════════════════════════════════════════

-- Everything sent to a customer, by whom, on which channel.
create table messages (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid references jobs(id) on delete cascade,
  division_id  uuid not null references divisions(id),
  at           timestamptz default now(),
  channel      text not null check (channel in ('whatsapp','email','sms')),
  to_addr      text,
  template     text,
  by_label     text,                     -- 'System' or a person's name
  status       text not null default 'queued',  -- queued | sent | delivered | failed
  subject      text,
  body         text,
  provider_id  text                      -- GHL message id / email id once sent
);
create index messages_job on messages (job_id, at desc);
alter table messages enable row level security;
create policy "messages_select" on messages for select to authenticated using (can_see_job(job_id));
create policy "messages_insert" on messages for insert to authenticated with check (in_division(division_id));

-- What prints on the documents, and the automatic message templates.
alter table divisions
  add column company   jsonb not null default '{}',
  add column templates jsonb not null default '{}';

update divisions set
  company = '{"address":"Earls Colne, Colchester, Essex","phone":"01787 000 000","email":"leaks@hubbgroupltd.co.uk","website":"hubbgroupltd.co.uk","company_no":"TBC","vat_no":"TBC","bank":"HUBB Group Maintenance Ltd · sort code TBC · account TBC","payment_terms":"Payment is due on receipt. Your report is released as soon as payment clears."}',
  templates = '{
    "booking_confirmed": {"channel":"whatsapp","body":"Hi {{first_name}}, your leak detection visit is booked for {{date}} at {{time}}. Our engineer {{engineer}} will call ahead. Job ref {{job_number}} - HUBB Group."},
    "on_the_way": {"channel":"whatsapp","body":"Hi {{first_name}}, {{engineer}} from HUBB Group is on the way to {{postcode}} and should be with you shortly."},
    "invoice": {"channel":"email","subject":"Your HUBB Group invoice {{invoice_number}}","body":"Hi {{first_name}},\n\nThanks for having us out today. Your invoice {{invoice_number}} for {{total}} is attached, and you can pay securely here: {{payment_link}}\n\nYour Leak Detection Report will be emailed to you automatically as soon as payment is received.\n\nHUBB Group Maintenance Ltd"},
    "report": {"channel":"email","subject":"Your Leak Detection Report - {{job_number}}","body":"Hi {{first_name}},\n\nThank you for your payment. Your Leak Detection Report for {{address}} is attached.\n\nIf you have any questions about the findings, reply to this email or call us on {{company_phone}}.\n\nHUBB Group Maintenance Ltd"},
    "payment_reminder": {"channel":"whatsapp","body":"Hi {{first_name}}, a reminder that invoice {{invoice_number}} for {{total}} is still outstanding. Pay here: {{payment_link}} - your report is sent the moment it clears. Thanks, HUBB Group."}
  }'
where slug = 'leak_detection';

update divisions set
  company = '{"address":"Earls Colne, Colchester, Essex","phone":"01787 000 000","email":"hello@hubbgroupltd.co.uk","website":"hubbgroupltd.co.uk","company_no":"TBC","vat_no":"TBC"}'
where slug = 'property_care';

-- A profile row appears the moment a user is created in Authentication →
-- Users, so the office can assign them to a division straight away.
create or replace function handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Until the server-side submit function exists, the engineer's own submit
-- writes the invoice and the pay item for the job they are assigned to.
-- Tighten these back to staff-only once that function is live.
create policy "invoices_engineer_insert" on invoices for insert to authenticated
  with check (assigned_to_me(job_id));
create policy "invoices_engineer_update" on invoices for update to authenticated
  using (assigned_to_me(job_id));
create policy "pay_engineer_insert" on pay_items for insert to authenticated
  with check (profile_id = auth.uid() and assigned_to_me(job_id));
create policy "pay_engineer_delete" on pay_items for delete to authenticated
  using (profile_id = auth.uid() and assigned_to_me(job_id) and status = 'held');
-- Customer payment pages mark the invoice paid without a login: that is a
-- server function too. For now the office marks paid by hand.
