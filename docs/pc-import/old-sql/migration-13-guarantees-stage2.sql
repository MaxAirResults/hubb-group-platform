-- ════════════════════════════════════════════════════════════════
-- Migration 13 — Guarantee Certificate module, STAGE 2.
--   • damp_work_type on quote lines (drives the guarantee period)
--   • settings (single-row company/legal config, seeded with PLACEHOLDERS)
--   • guarantees immutability trigger (issued rows can't be edited)
-- Idempotent. SQL Editor → paste → Run.
-- ════════════════════════════════════════════════════════════════

-- 2.1 — explicit work-type classification (no string-matching descriptions)
alter table quote_lines
  add column if not exists damp_work_type text
    check (damp_work_type is null or damp_work_type in
      ('chemical_dpc','timber_treatment','waterproof_render','structural_waterproofing','replastering'));

-- 2.4 — settings: one source of truth for the legal entity + terms version.
create table if not exists settings (
  id boolean primary key default true check (id),   -- enforce a single row
  legal_entity_name text,
  company_number text,
  registered_office text,
  telephone text,
  email text,
  current_terms_version text,
  updated_at timestamptz not null default now()
);
alter table settings enable row level security;
drop policy if exists settings_staff on settings;
create policy settings_staff on settings
  for all to authenticated using (is_staff()) with check (is_staff());

-- PLACEHOLDER row — swap company_number + terms version for the real values
-- before any certificate is issued.
insert into settings (id, legal_entity_name, company_number, registered_office, telephone, email, current_terms_version)
values (true,
  'HUBB Group Property Care Ltd',
  'PLACEHOLDER-COMPANY-NO',
  'Unit 21, Blackwells House, Coggeshall Road, Earls Colne, Essex CO6 2JX',
  '01206 615212',
  'propertycare@hubbgroupltd.co.uk',
  'DRAFT-v1')
on conflict (id) do nothing;

-- 2.5 — immutability: once a guarantee is issued, its snapshot fields are frozen.
-- Only transfer (transferred_to/at), voiding (status→void, void_reason, voided_at)
-- and writing the pdf_path are permitted afterwards.
create or replace function guarantees_immutable()
returns trigger language plpgsql as $$
begin
  if old.status = 'issued' then
    if new.certificate_number      is distinct from old.certificate_number
    or new.customer_name           is distinct from old.customer_name
    or new.property_address        is distinct from old.property_address
    or new.defect_description      is distinct from old.defect_description
    or new.legal_entity_name       is distinct from old.legal_entity_name
    or new.company_number          is distinct from old.company_number
    or new.guaranteed_items::text  is distinct from old.guaranteed_items::text
    or new.excluded_items::text    is distinct from old.excluded_items::text
    or new.guaranteed_value_ex_vat is distinct from old.guaranteed_value_ex_vat
    or new.exclusions::text        is distinct from old.exclusions::text
    or new.exclusions_other        is distinct from old.exclusions_other
    or new.terms_version           is distinct from old.terms_version
    or new.commencement_date       is distinct from old.commencement_date
    or new.expiry_date             is distinct from old.expiry_date
    or new.job_id                  is distinct from old.job_id
    then
      raise exception 'Issued guarantee % is immutable and cannot be modified', old.certificate_number;
    end if;
  end if;
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists guarantees_immutable_trg on guarantees;
create trigger guarantees_immutable_trg
  before update on guarantees
  for each row execute function guarantees_immutable();
