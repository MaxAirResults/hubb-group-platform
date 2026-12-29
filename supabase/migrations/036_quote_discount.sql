-- 036: a discount on the quote itself, with Lewis's say-so below the lowest price.
--   Surveyors can take a quote down to the sheet's LOWEST figures without asking.
--   Anything under that is a request: status 'pending' until Lewis approves or declines.
--   The quote cannot be sent while a request is pending or declined.
alter table quotes
  add column if not exists discount_ex_vat numeric not null default 0,
  add column if not exists discount_reason text,
  add column if not exists discount_status text check (discount_status is null or discount_status in ('ok','pending','approved','declined')),
  add column if not exists discount_requested_by uuid,
  add column if not exists discount_requested_at timestamptz,
  add column if not exists discount_decided_by uuid,
  add column if not exists discount_decided_at timestamptz,
  add column if not exists discount_note text;

-- Surveyors see the lowest prices (they are on the paper sheet they carry). Cost stays office-only.
create or replace view price_floors with (security_invoker = false) as
  select item_id, floor_price, floor_extra from price_item_costs;
grant select on price_floors to authenticated;

-- Totals: lines less the discount; VAT and deposit follow the net figure.
create or replace function quote_recalc(p_quote uuid) returns void language plpgsql security definer set search_path = public as $$
declare gross numeric; vat_gross numeric; net numeric; vat numeric; dep_pct numeric; q quotes;
begin
  select * into q from quotes where id = p_quote;
  if q.id is null or q.engine <> 'v2' then return; end if;
  select coalesce(sum(line_total), 0), coalesce(sum(round(line_total * coalesce(vat_rate, 20) / 100, 2)), 0) into gross, vat_gross from quote_lines where quote_id = p_quote;
  net := greatest(0, gross - coalesce(q.discount_ex_vat, 0));
  vat := case when gross > 0 then round(vat_gross * net / gross, 2) else 0 end;
  dep_pct := coalesce(q.deposit_pct, (select deposit_pct from pc_settings limit 1), 20);
  update quotes set subtotal = net, vat_amount = vat, total_inc_vat = net + vat, deposit_pct = dep_pct,
    deposit_amount = round((net + vat) * dep_pct / 100, 2) where id = p_quote;
end $$;

-- Guard: surveyors change the discount only through the server; a pending or declined request blocks sending.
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
    if TG_OP = 'UPDATE' and (NEW.discount_ex_vat is distinct from OLD.discount_ex_vat or NEW.discount_status is distinct from OLD.discount_status) then
      raise exception 'Discounts are applied from the quote''s Discount button';
    end if;
  end if;
  if NEW.engine = 'v2' then
    select coalesce(NEW.total_inc_vat, 0) > coalesce((select quote_signoff_limit from pc_settings limit 1), -1) into NEW.needs_approval;
    if TG_OP = 'UPDATE' and NEW.sent_to_customer_at is not null and OLD.sent_to_customer_at is null then
      if NEW.needs_approval and NEW.approved_at is null then raise exception 'This quote needs office approval before it can be sent'; end if;
      if NEW.discount_status = 'pending' then raise exception 'The discount is waiting for Lewis'; end if;
      if NEW.discount_status = 'declined' then raise exception 'Lewis declined that discount - change it before sending'; end if;
      select count(*) into bad from quote_lines where quote_id = NEW.id and (office_to_price or unit_price is null);
      if bad > 0 then raise exception 'Office to price: % line(s) still need a price', bad; end if;
      if NEW.valid_until is null then NEW.valid_until = current_date + coalesce(NEW.valid_days, 30); end if;
    end if;
  end if;
  NEW.status = quote_status_of(NEW);
  return NEW;
end $$;
