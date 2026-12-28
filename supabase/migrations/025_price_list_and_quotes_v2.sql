-- 025: price list + on-site quote generator (David's free surveys, and the
-- same tool for paid quotes). Extends the survey app's tables rather than
-- adding a second quote system. Money columns stay numeric pounds (284 live
-- lines and the old PDFs read them); the app computes in whole pence.

-- ── Categories ───────────────────────────────────────────────────────────
create table if not exists price_categories (
  slug text primary key, name text not null, sort int not null default 0, active boolean not null default true
);
insert into price_categories (slug, name, sort) values
  ('damp_proofing','Damp proofing',10), ('mould_treatment','Mould treatment',20), ('ventilation','Ventilation',30),
  ('timber','Timber',40), ('plastering','Plastering and making good',50), ('insulation','Insulation',60),
  ('external','External works',70), ('other','Other',80)
on conflict (slug) do nothing;
-- old slugs → new
update pricing_templates set category = 'mould_treatment' where category = 'mould_remediation';
update pricing_templates set category = 'other' where category = 'survey';
insert into price_categories (slug, name, sort) select distinct category, initcap(replace(category,'_',' ')), 90 from pricing_templates where category not in (select slug from price_categories) on conflict do nothing;
alter table pricing_templates drop constraint if exists pricing_templates_category_fkey;
alter table pricing_templates add constraint pricing_templates_category_fkey foreign key (category) references price_categories(slug) on update cascade;

-- ── Items: description = name on the quote, specification = plain-English line ─
alter table pricing_templates
  add column if not exists code text,
  add column if not exists min_charge numeric,
  add column if not exists vat_rate numeric not null default 20,
  add column if not exists included text,
  add column if not exists not_included text,
  add column if not exists guarantee text,
  add column if not exists notes text,
  add column if not exists sort int not null default 0,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now(),
  add column if not exists updated_by uuid references profiles(id);
create unique index if not exists pricing_templates_code_idx on pricing_templates (lower(code)) where code is not null and code <> '';
alter table pricing_templates drop constraint if exists pricing_templates_unit_check;
alter table pricing_templates add constraint pricing_templates_unit_check check (unit in ('each','item','m','m2','day','fixed','hr'));
update pricing_templates set unit = 'each' where unit = 'item';

-- Cost price lives in its own table: the database, not the screen, keeps it from surveyors.
create table if not exists price_item_costs (
  item_id uuid primary key references pricing_templates(id) on delete cascade,
  cost numeric, updated_at timestamptz default now(), updated_by uuid references profiles(id)
);
alter table price_item_costs enable row level security;
drop policy if exists price_costs_admin on price_item_costs;
create policy price_costs_admin on price_item_costs for all to authenticated
  using (auth_role() in ('admin','owner')) with check (auth_role() in ('admin','owner'));

-- Who changed what, when.
create table if not exists price_history (
  id uuid primary key default gen_random_uuid(),
  item_id uuid, table_name text not null, op text not null,
  changed_by uuid, changed_at timestamptz not null default now(),
  before jsonb, after jsonb
);
alter table price_history enable row level security;
drop policy if exists price_history_staff on price_history;
create policy price_history_staff on price_history for select to authenticated using (is_staff());
create or replace function price_audit() returns trigger language plpgsql security definer set search_path = public as $$
declare rec jsonb := case when TG_OP = 'DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
begin
  -- pricing_templates rows carry id; price_item_costs rows carry item_id
  insert into price_history (item_id, table_name, op, changed_by, before, after)
  values (coalesce((rec->>'id')::uuid, (rec->>'item_id')::uuid), TG_TABLE_NAME, TG_OP, auth.uid(),
          case when TG_OP = 'INSERT' then null else to_jsonb(OLD) end,
          case when TG_OP = 'DELETE' then null else to_jsonb(NEW) end);
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end $$;
drop trigger if exists pricing_templates_audit on pricing_templates;
create trigger pricing_templates_audit after insert or update or delete on pricing_templates for each row execute function price_audit();
drop trigger if exists price_item_costs_audit on price_item_costs;
create trigger price_item_costs_audit after insert or update or delete on price_item_costs for each row execute function price_audit();
create or replace function touch_price_item() returns trigger language plpgsql as $$
begin NEW.updated_at = now(); NEW.updated_by = coalesce(auth.uid(), NEW.updated_by); return NEW; end $$;
drop trigger if exists pricing_templates_touch on pricing_templates;
create trigger pricing_templates_touch before update on pricing_templates for each row execute function touch_price_item();

-- Price list: only admins/owners write; surveyors and managers read.
drop policy if exists pricing_staff_all on pricing_templates;
create policy pricing_admin_all on pricing_templates for all to authenticated
  using (auth_role() in ('admin','owner')) with check (auth_role() in ('admin','owner'));
alter table price_categories enable row level security;
drop policy if exists price_categories_read on price_categories;
create policy price_categories_read on price_categories for select to authenticated using (auth_role() is not null);
drop policy if exists price_categories_admin on price_categories;
create policy price_categories_admin on price_categories for all to authenticated
  using (auth_role() in ('admin','owner')) with check (auth_role() in ('admin','owner'));

-- ── Settings for the generator ───────────────────────────────────────────
alter table pc_settings
  add column if not exists quote_signoff_limit numeric,            -- inc VAT; null = every quote needs approval
  add column if not exists deposit_pct numeric not null default 20,
  add column if not exists quote_valid_days int not null default 30;
-- surveyors need to read the limit and deposit (not the company row's other fields... they are harmless)
drop policy if exists settings_read on pc_settings;
create policy settings_read on pc_settings for select to authenticated using (auth_role() is not null);

-- ── Quotes v2 columns ────────────────────────────────────────────────────
alter table quotes
  add column if not exists engine text not null default 'legacy' check (engine in ('legacy','v2')),
  add column if not exists status text not null default 'draft'
    check (status in ('draft','awaiting_approval','approved','sent','accepted','declined')),
  add column if not exists created_by uuid references profiles(id),
  add column if not exists deposit_pct numeric,
  add column if not exists deposit_amount numeric,
  add column if not exists needs_approval boolean not null default true,
  add column if not exists pdf_path text,
  add column if not exists updated_at timestamptz default now();

alter table quote_lines
  add column if not exists group_key text not null default 'cause' check (group_key in ('cause','making_good')),
  add column if not exists location text,
  add column if not exists note text,
  add column if not exists price_item_id uuid references pricing_templates(id),
  add column if not exists office_to_price boolean not null default false,
  add column if not exists min_charge numeric,
  add column if not exists vat_rate numeric,
  add column if not exists line_total numeric;

create table if not exists quote_line_photos (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references quote_lines(id) on delete cascade,
  job_id uuid not null references survey_jobs(id) on delete cascade,
  path text not null, caption text, created_at timestamptz default now()
);
alter table quote_line_photos enable row level security;
drop policy if exists quote_line_photos_all on quote_line_photos;
create policy quote_line_photos_all on quote_line_photos for all to authenticated
  using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());

-- Status is derived from the same timestamps the old builder writes, so both agree.
create or replace function quote_status_of(q quotes) returns text language sql immutable as $$
  select case
    when q.customer_response = 'accepted' then 'accepted'
    when q.customer_response = 'declined' then 'declined'
    when q.sent_to_customer_at is not null then 'sent'
    when q.approved_at is not null then 'approved'
    when q.submitted_for_approval_at is not null and q.rejected_at is null then 'awaiting_approval'
    else 'draft' end
$$;

-- The rules. Surveyors cannot touch prices, approve, or send what isn't ready.
create or replace function quotes_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare staff boolean := is_staff(); bad int;
begin
  NEW.updated_at = now();
  if TG_OP = 'INSERT' then NEW.created_by = coalesce(NEW.created_by, auth.uid()); end if;
  if not staff and auth.uid() is not null then
    if TG_OP = 'UPDATE' and (NEW.approved_at is distinct from OLD.approved_at or NEW.rejected_at is distinct from OLD.rejected_at
        or NEW.reviewed_by is distinct from OLD.reviewed_by or NEW.needs_approval is distinct from OLD.needs_approval) then
      raise exception 'Only the office can approve or reject a quote';
    end if;
  end if;
  if NEW.engine = 'v2' then
    -- needs_approval: over the sign-off limit, or no limit set
    select coalesce(NEW.total_inc_vat, 0) > coalesce((select quote_signoff_limit from pc_settings limit 1), -1) into NEW.needs_approval;
    if TG_OP = 'UPDATE' and NEW.sent_to_customer_at is not null and OLD.sent_to_customer_at is null then
      if NEW.needs_approval and NEW.approved_at is null then raise exception 'This quote needs office approval before it can be sent'; end if;
      select count(*) into bad from quote_lines where quote_id = NEW.id and (office_to_price or unit_price is null);
      if bad > 0 then raise exception 'Office to price: % line(s) still need a price', bad; end if;
      if NEW.valid_until is null then NEW.valid_until = current_date + coalesce(NEW.valid_days, 30); end if;
    end if;
  end if;
  NEW.status = quote_status_of(NEW);
  return NEW;
end $$;
drop trigger if exists quotes_guard_trg on quotes;
create trigger quotes_guard_trg before insert or update on quotes for each row execute function quotes_guard();

create or replace function quote_lines_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare item pricing_templates; q quotes; staff boolean := is_staff();
begin
  select * into q from quotes where id = NEW.quote_id;
  if q.engine = 'v2' then
    if q.sent_to_customer_at is not null and not staff then raise exception 'This quote has been sent and cannot be changed'; end if;
    if NEW.price_item_id is not null then
      select * into item from pricing_templates where id = NEW.price_item_id;
      if not staff then
        -- the price is the list price, full stop
        if item.unit_price is null then raise exception 'That item has no price yet - add it as Office to price'; end if;
        NEW.unit_price = item.unit_price; NEW.min_charge = item.min_charge; NEW.vat_rate = item.vat_rate;
        NEW.office_to_price = false;
      else
        NEW.unit_price = coalesce(NEW.unit_price, item.unit_price); NEW.min_charge = coalesce(NEW.min_charge, item.min_charge); NEW.vat_rate = coalesce(NEW.vat_rate, item.vat_rate);
      end if;
    elsif not staff then
      -- anything off the list is 'office to price' at £0 until an admin prices it
      if not NEW.office_to_price or coalesce(NEW.unit_price, 0) <> 0 then raise exception 'Items not on the price list must be added as Office to price'; end if;
    end if;
    if coalesce(NEW.quantity, 0) <= 0 then raise exception 'Quantity must be more than zero'; end if;
    if coalesce(NEW.unit_price, 0) < 0 and not staff then raise exception 'No discounts or negative lines'; end if;
    NEW.vat_rate = coalesce(NEW.vat_rate, 20);
    NEW.line_total = greatest(round(coalesce(NEW.quantity, 1) * coalesce(NEW.unit_price, 0), 2), coalesce(NEW.min_charge, 0));
  else
    NEW.line_total = round(coalesce(NEW.quantity, 1) * coalesce(NEW.unit_price, 0), 2);
  end if;
  return NEW;
end $$;
drop trigger if exists quote_lines_guard_trg on quote_lines;
create trigger quote_lines_guard_trg before insert or update on quote_lines for each row execute function quote_lines_guard();

-- Totals: for v2 quotes the database adds up the lines (VAT per line, rounded half up, in pence).
create or replace function quote_recalc(p_quote uuid) returns void language plpgsql security definer set search_path = public as $$
declare sub numeric; vat numeric; dep_pct numeric; q quotes;
begin
  select * into q from quotes where id = p_quote;
  if q.id is null or q.engine <> 'v2' then return; end if;
  select coalesce(sum(line_total), 0), coalesce(sum(round(line_total * coalesce(vat_rate, 20) / 100, 2)), 0) into sub, vat from quote_lines where quote_id = p_quote;
  dep_pct := coalesce(q.deposit_pct, (select deposit_pct from pc_settings limit 1), 20);
  update quotes set subtotal = sub, vat_amount = vat, total_inc_vat = sub + vat, deposit_pct = dep_pct,
    deposit_amount = round((sub + vat) * dep_pct / 100, 2) where id = p_quote;
end $$;
create or replace function quote_lines_recalc() returns trigger language plpgsql as $$
begin
  perform quote_recalc(coalesce(NEW.quote_id, OLD.quote_id));
  if TG_OP = 'DELETE' then return OLD; end if; return NEW;
end $$;
drop trigger if exists quote_lines_recalc_trg on quote_lines;
create trigger quote_lines_recalc_trg after insert or update or delete on quote_lines for each row execute function quote_lines_recalc();

-- Surveyors may now open quotes on their own jobs (the old policies already allow owns_job); the
-- guards above are what stop them changing prices. Nothing else to loosen.
