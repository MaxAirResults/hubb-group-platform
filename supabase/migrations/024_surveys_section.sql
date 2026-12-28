-- 024: the survey app moves in. These are the survey app's tables, recreated
-- here so the two apps share one database and one sign-in. Table names are
-- kept so the ported code runs unchanged, except two that clashed:
--   profiles  -> pc_profiles  (a view over the group's profiles + Property Care membership)
--   counters  -> pc_counters
--   settings  -> pc_settings  (plain rename, 'settings' is too generic)
-- Roles come from Property Care division membership; a group owner is 'owner'.

alter table profiles add column if not exists qualifications text;

create or replace function pc_division_id() returns uuid
language sql stable set search_path = public as $$
  select id from divisions where slug = 'property_care'
$$;

-- Old-app role helpers, re-based on division membership.
create or replace function auth_role() returns text
language sql security definer stable set search_path = public as $$
  select case
    when exists (select 1 from profiles where id = auth.uid() and is_group_owner) then 'owner'
    else (select role from division_members where profile_id = auth.uid() and division_id = pc_division_id())
  end
$$;
create or replace function is_staff() returns boolean
language sql security definer stable set search_path = public as $$
  select coalesce(auth_role() in ('admin','owner','manager'), false)
$$;

create or replace view pc_profiles with (security_invoker = true) as
  select p.id, p.full_name, p.email, p.phone, p.active, p.created_at, p.qualifications,
         case when p.is_group_owner then 'owner' else m.role end as role
  from profiles p
  left join division_members m on m.profile_id = p.id and m.division_id = pc_division_id()
  where p.is_group_owner or m.profile_id is not null;

-- ── Jobs, survey, photos ─────────────────────────────────────────────────
create table if not exists survey_jobs (
  id uuid primary key default gen_random_uuid(),
  job_number text unique not null,
  status text not null default 'booked'
    check (status in ('booked','in_progress','survey_complete','quote_pending_approval','quote_approved',
                      'quote_rejected','quote_sent','accepted','declined','cancelled')),
  assigned_surveyor_id uuid references profiles(id),
  created_by uuid references profiles(id),
  customer_name text not null,
  customer_email text not null default '',
  customer_phone text,
  property_address text not null,
  property_postcode text not null default '',
  property_type text, property_age text, tenure text,
  survey_date date, survey_time text, notes text,
  created_at timestamptz default now(), updated_at timestamptz default now(),
  ghl_contact_id text, ghl_opportunity_id text, ghl_appointment_id text,
  survey_unlocked boolean not null default false,
  practical_completion_date date, payment_received_at timestamptz,
  pipeline_stage text, pipeline_note text, works_booked_date date,
  survey_fee_link text, survey_fee_plink_id text, survey_fee_paid_at timestamptz, report_payment_requested_at timestamptz,
  xero_survey_invoice_id text, xero_survey_invoice_number text,
  xero_deposit_invoice_id text, xero_deposit_invoice_number text,
  xero_balance_invoice_id text, xero_balance_invoice_number text,
  deposit_pct numeric,
  deposit_stripe_link text, deposit_plink_id text, deposit_paid_at timestamptz,
  balance_stripe_link text, balance_plink_id text, balance_paid_at timestamptz,
  brain_context text, last_agent_run_at timestamptz,
  assigned_engineer_id uuid references profiles(id),
  works_start_date date, works_days int, works_status text,
  -- new: free survey (David) vs paid standard/advanced (Terry and co)
  survey_type text check (survey_type is null or survey_type in ('free','standard','advanced')),
  -- new: the works job on the group board this survey became
  group_job_id uuid references jobs(id)
);
create index if not exists survey_jobs_surveyor_idx on survey_jobs (assigned_surveyor_id, survey_date);
create index if not exists survey_jobs_stage_idx on survey_jobs (pipeline_stage);

create table if not exists survey_data (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade unique,
  surveyor_id uuid references profiles(id),
  damp_type text[], severity text check (severity is null or severity in ('minor','moderate','severe')),
  primary_cause text, summary_findings text, technical_findings text,
  room_readings jsonb default '[]', recommendations jsonb default '[]',
  surveyor_signature text, completed_at timestamptz, created_at timestamptz default now(),
  overall_condition text, previous_treatment boolean, previous_treatment_detail text, urgency text,
  last_step int default 1, externals jsonb, respiratory_concern boolean, respiratory_detail text, respiratory_count text,
  conclusion text, started_at timestamptz, works_duration text, video_sent_at timestamptz, materials jsonb,
  guarantee_exclusions jsonb not null default '[]'::jsonb, guarantee_exclusions_other text, guarantee_exclusions_completed_at timestamptz,
  owner_comments text, condition_on_day text, moisture_maps jsonb not null default '[]'::jsonb, video_path text,
  timber_visible text, timber_hidden text, timber_access text
);

create table if not exists survey_photos (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade,
  room_name text, photo_url text not null, caption text, uploaded_at timestamptz default now()
);
create index if not exists survey_photos_job_idx on survey_photos (job_id);

-- ── Quotes ───────────────────────────────────────────────────────────────
create table if not exists quotes (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade,
  quote_number text unique not null,
  label text,
  subtotal numeric, vat_rate numeric default 20, vat_amount numeric, total_inc_vat numeric,
  valid_days int default 30, valid_until date,
  submitted_for_approval_at timestamptz, submitted_by uuid references profiles(id),
  reviewed_by uuid references profiles(id), approved_at timestamptz, rejected_at timestamptz, rejection_reason text,
  sent_to_customer_at timestamptz, sent_by uuid references profiles(id),
  customer_response text check (customer_response is null or customer_response in ('accepted','declined')),
  customer_responded_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists quotes_job_idx on quotes (job_id);

create table if not exists quote_lines (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade,
  quote_id uuid references quotes(id) on delete cascade,
  sort_order int default 0,
  description text not null, specification text,
  quantity numeric default 1, unit text default 'item', unit_price numeric not null,
  total numeric generated always as (quantity * unit_price) stored,
  is_damp_proofing boolean not null default false,
  damp_work_type text check (damp_work_type is null or damp_work_type in
    ('chemical_dpc','timber_treatment','waterproof_render','structural_waterproofing','replastering')),
  is_ibg boolean not null default false,
  is_survey_credit boolean not null default false
);
create index if not exists quote_lines_quote_idx on quote_lines (quote_id);

create table if not exists pricing_templates (
  id uuid primary key default gen_random_uuid(),
  category text not null, description text not null, specification text,
  unit text default 'item', unit_price numeric, active boolean default true
);

-- ── Guarantees, settings, counters ───────────────────────────────────────
create table if not exists guarantees (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references survey_jobs(id),
  survey_id uuid not null references survey_data(id),
  quote_id uuid not null references quotes(id),
  certificate_number text unique not null,
  customer_name text not null, property_address text not null, defect_description text not null,
  legal_entity_name text not null, company_number text not null,
  guaranteed_items jsonb not null, excluded_items jsonb not null default '[]'::jsonb,
  guaranteed_value_ex_vat numeric(10,2) not null,
  manufacturer_guarantee_provider text, manufacturer_guarantee_ref text,
  exclusions jsonb not null default '[]'::jsonb, exclusions_other text, terms_version text not null,
  ibg_provider text, ibg_policy_number text, ibg_term_years int,
  commencement_date date not null, expiry_date date not null,
  status text not null default 'draft' check (status in ('draft','issued','void')),
  issued_at timestamptz, issued_by uuid references profiles(id), void_reason text, voided_at timestamptz,
  pdf_path text, transferred_to text, transferred_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists guarantees_job_idx on guarantees (job_id);

create or replace function guarantees_immutable() returns trigger language plpgsql as $$
begin
  if old.status = 'issued' then
    if new.certificate_number is distinct from old.certificate_number or new.customer_name is distinct from old.customer_name
    or new.property_address is distinct from old.property_address or new.defect_description is distinct from old.defect_description
    or new.legal_entity_name is distinct from old.legal_entity_name or new.company_number is distinct from old.company_number
    or new.guaranteed_items::text is distinct from old.guaranteed_items::text or new.excluded_items::text is distinct from old.excluded_items::text
    or new.guaranteed_value_ex_vat is distinct from old.guaranteed_value_ex_vat or new.exclusions::text is distinct from old.exclusions::text
    or new.exclusions_other is distinct from old.exclusions_other or new.terms_version is distinct from old.terms_version
    or new.commencement_date is distinct from old.commencement_date or new.expiry_date is distinct from old.expiry_date
    or new.job_id is distinct from old.job_id then
      raise exception 'Issued guarantee % is immutable and cannot be modified', old.certificate_number;
    end if;
  end if;
  new.updated_at = now();
  return new;
end $$;
drop trigger if exists guarantees_immutable_trg on guarantees;
create trigger guarantees_immutable_trg before update on guarantees for each row execute function guarantees_immutable();

create table if not exists pc_settings (
  id boolean primary key default true check (id),
  legal_entity_name text, company_number text, registered_office text, telephone text, email text,
  current_terms_version text, updated_at timestamptz not null default now()
);

create table if not exists pc_counters (name text primary key, value int not null default 0);

create or replace function next_certificate_number() returns text
language plpgsql security definer set search_path = public as $$
declare yr text := to_char(now() at time zone 'Europe/London', 'YYYY'); key text := 'guarantee_' || yr; n int;
begin
  insert into pc_counters (name, value) values (key, 0) on conflict (name) do nothing;
  update pc_counters set value = greatest(value, 299) + 1 where name = key returning value into n;
  return 'GTE-' || yr || '-' || lpad(n::text, 4, '0');
end $$;

create or replace function generate_quote_number() returns text
language plpgsql security definer set search_path = public as $$
declare n int; yr text := to_char(now(), 'YYYY');
begin
  select coalesce(max(substring(quote_number from '(\d+)$')::int), 0) + 1 into n from quotes where quote_number like 'QT-' || yr || '-%';
  return 'QT-' || yr || '-' || lpad(n::text, 4, '0');
end $$;

create or replace function generate_job_number() returns text
language plpgsql security definer set search_path = public as $$
declare n int; yr text := to_char(now(), 'YYYY');
begin
  select coalesce(max(substring(job_number from '(\d+)$')::int), 0) + 1 into n from survey_jobs where job_number like 'SRV-' || yr || '-%';
  return 'SRV-' || yr || '-' || lpad(n::text, 4, '0');
end $$;

-- ── Everything else the old app kept ─────────────────────────────────────
create table if not exists audit_log (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade, user_id uuid references profiles(id),
  action text not null, detail text, created_at timestamptz default now()
);
create index if not exists audit_log_job_idx on audit_log (job_id, created_at desc);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade, job_id uuid references survey_jobs(id) on delete cascade,
  type text not null, message text not null, read boolean default false, created_at timestamptz default now()
);
create index if not exists notifications_user_idx on notifications (user_id, read);

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade, endpoint text unique not null,
  subscription jsonb not null, created_at timestamptz default now()
);

create table if not exists app_integrations (
  provider text primary key, access_token text, refresh_token text, expires_at timestamptz,
  tenant_id text, tenant_name text, connected_by uuid references profiles(id),
  connected_at timestamptz default now(), updated_at timestamptz default now(), meta jsonb default '{}'::jsonb
);

create table if not exists brain_queue (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade,
  kind text not null, mode text not null default 'ai', status text not null default 'pending',
  draft_subject text, draft_body text, draft_to text, draft_cc text, draft_attach jsonb default '[]'::jsonb,
  reason text, inbound text, snooze_until timestamptz, created_at timestamptz default now(), updated_at timestamptz default now(),
  acted_by uuid references profiles(id), sent_at timestamptz, source_ts timestamptz, note text, channel text, reasoning text
);
create unique index if not exists brain_queue_active_uniq on brain_queue (job_id, kind) where status in ('pending','snoozed');

create table if not exists kb_entries (
  id uuid primary key default gen_random_uuid(),
  category text not null default 'faq', title text not null, content text not null, tags text[] default '{}',
  active boolean not null default true, pinned boolean not null default false, sort int default 0,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table if not exists agent_directives (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'rule' check (kind in ('rule','template','sop')),
  title text not null, content text not null, trigger text, tags text[] default '{}',
  active boolean not null default true, sort int default 0, created_at timestamptz default now(), updated_at timestamptz default now()
);
create table if not exists agent_sessions (
  key text primary key, messages jsonb not null default '[]', summary text, system_hash text, pending_action jsonb,
  turns int not null default 0, started_at timestamptz default now(), updated_at timestamptz default now()
);
create table if not exists agent_log (
  id uuid primary key default gen_random_uuid(), session_key text, channel text, user_text text, reply text,
  tool_calls jsonb default '[]', fast_path text, model text, iterations int, duration_ms int,
  input_tokens int, cached_tokens int, output_tokens int, error text, created_at timestamptz default now()
);
create table if not exists surveyor_calendar (
  id uuid primary key default gen_random_uuid(),
  surveyor_id uuid not null references profiles(id) on delete cascade,
  start_date date not null, end_date date not null, type text not null default 'time_off', note text,
  start_time time, end_time time, created_at timestamptz default now()
);
create table if not exists works_updates (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references survey_jobs(id) on delete cascade, engineer_id uuid references profiles(id),
  note text, percent_complete int, photos jsonb, is_completion boolean default false, created_at timestamptz default now()
);

-- ── Helpers + notifications trigger ──────────────────────────────────────
create or replace function owns_job(p_job_id uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from survey_jobs where id = p_job_id and (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid()))
$$;

create or replace function notify_on_job_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (TG_OP = 'INSERT') then
    insert into notifications (user_id, job_id, type, message)
    select id, NEW.id, 'job_booked', 'New job booked: ' || NEW.customer_name
    from pc_profiles where role in ('admin','manager') and active is not false;
  elsif (TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status) then
    if NEW.status = 'quote_pending_approval' then
      insert into notifications (user_id, job_id, type, message)
      select id, NEW.id, 'quote_submitted', 'Quote awaiting approval: ' || NEW.customer_name
      from pc_profiles where role in ('admin','manager','owner') and active is not false;
    elsif NEW.status = 'quote_approved' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message) values (NEW.assigned_surveyor_id, NEW.id, 'quote_approved', 'Your quote was approved: ' || NEW.customer_name);
    elsif NEW.status = 'quote_rejected' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message) values (NEW.assigned_surveyor_id, NEW.id, 'quote_rejected', 'Your quote was rejected - please revise: ' || NEW.customer_name);
    elsif NEW.status = 'quote_sent' and NEW.assigned_surveyor_id is not null then
      insert into notifications (user_id, job_id, type, message) values (NEW.assigned_surveyor_id, NEW.id, 'quote_sent', 'Quote sent to customer: ' || NEW.customer_name);
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists trg_notify_job_change on survey_jobs;
create trigger trg_notify_job_change after insert or update on survey_jobs for each row execute function notify_on_job_change();

-- ── Row-level security ───────────────────────────────────────────────────
alter table survey_jobs enable row level security;
alter table survey_data enable row level security;
alter table survey_photos enable row level security;
alter table quotes enable row level security;
alter table quote_lines enable row level security;
alter table pricing_templates enable row level security;
alter table guarantees enable row level security;
alter table pc_settings enable row level security;
alter table pc_counters enable row level security;
alter table audit_log enable row level security;
alter table notifications enable row level security;
alter table push_subscriptions enable row level security;
alter table app_integrations enable row level security;
alter table brain_queue enable row level security;
alter table kb_entries enable row level security;
alter table agent_directives enable row level security;
alter table agent_sessions enable row level security;
alter table agent_log enable row level security;
alter table surveyor_calendar enable row level security;
alter table works_updates enable row level security;

drop policy if exists jobs_select on survey_jobs;
create policy jobs_select on survey_jobs for select to authenticated using (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid() or is_staff());
drop policy if exists jobs_insert_staff on survey_jobs;
create policy jobs_insert_staff on survey_jobs for insert to authenticated with check (is_staff());
drop policy if exists jobs_update on survey_jobs;
create policy jobs_update on survey_jobs for update to authenticated using (assigned_surveyor_id = auth.uid() or assigned_engineer_id = auth.uid() or is_staff());

drop policy if exists survey_data_all on survey_data;
create policy survey_data_all on survey_data for all to authenticated
  using (surveyor_id = auth.uid() or owns_job(job_id) or is_staff()) with check (surveyor_id = auth.uid() or owns_job(job_id) or is_staff());
drop policy if exists photos_all on survey_photos;
create policy photos_all on survey_photos for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());
drop policy if exists quotes_all on quotes;
create policy quotes_all on quotes for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());
drop policy if exists quote_lines_all on quote_lines;
create policy quote_lines_all on quote_lines for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());
drop policy if exists pricing_select on pricing_templates;
create policy pricing_select on pricing_templates for select to authenticated using (auth_role() is not null);
drop policy if exists pricing_staff_all on pricing_templates;
create policy pricing_staff_all on pricing_templates for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists guarantees_staff_all on guarantees;
create policy guarantees_staff_all on guarantees for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists settings_staff on pc_settings;
create policy settings_staff on pc_settings for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists audit_select_staff on audit_log;
create policy audit_select_staff on audit_log for select to authenticated using (is_staff() or owns_job(job_id));
drop policy if exists audit_insert on audit_log;
create policy audit_insert on audit_log for insert to authenticated with check (auth_role() is not null);
drop policy if exists notifications_own on notifications;
create policy notifications_own on notifications for all to authenticated using (user_id = auth.uid()) with check (auth_role() is not null);
drop policy if exists push_subs_own on push_subscriptions;
create policy push_subs_own on push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists brain_queue_staff on brain_queue;
create policy brain_queue_staff on brain_queue for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists kb_entries_staff on kb_entries;
create policy kb_entries_staff on kb_entries for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists agent_directives_staff on agent_directives;
create policy agent_directives_staff on agent_directives for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists agent_log_staff_read on agent_log;
create policy agent_log_staff_read on agent_log for select to authenticated using (is_staff());
drop policy if exists calendar_select on surveyor_calendar;
create policy calendar_select on surveyor_calendar for select to authenticated using (surveyor_id = auth.uid() or is_staff());
drop policy if exists calendar_write on surveyor_calendar;
create policy calendar_write on surveyor_calendar for all to authenticated using (surveyor_id = auth.uid() or is_staff()) with check (surveyor_id = auth.uid() or is_staff());
drop policy if exists works_updates_all on works_updates;
create policy works_updates_all on works_updates for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());
-- app_integrations, pc_counters, agent_sessions: no policies = service role only.

-- ── Storage: the survey app's bucket, same name so stored paths keep working ─
insert into storage.buckets (id, name, public) values ('survey-files', 'survey-files', false) on conflict (id) do nothing;

create or replace function storage_job_allowed(object_name text) returns boolean
language plpgsql security definer stable set search_path = public as $$
declare jid uuid;
begin
  begin jid := split_part(object_name, '/', 1)::uuid; exception when others then return is_staff(); end;
  return is_staff() or owns_job(jid);
end $$;
drop policy if exists survey_files_insert on storage.objects;
create policy survey_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'survey-files' and storage_job_allowed(name));
drop policy if exists survey_files_select on storage.objects;
create policy survey_files_select on storage.objects for select to authenticated using (bucket_id = 'survey-files' and storage_job_allowed(name));
drop policy if exists survey_files_update on storage.objects;
create policy survey_files_update on storage.objects for update to authenticated using (bucket_id = 'survey-files' and storage_job_allowed(name));
drop policy if exists survey_files_delete on storage.objects;
create policy survey_files_delete on storage.objects for delete to authenticated using (bucket_id = 'survey-files' and storage_job_allowed(name));
