-- 034: the price list works like the surveyors' paper sheet.
--   PRICE covers a set quantity (covers_qty of the unit), then EACH EXTRA (extra_price) per unit over.
--   Items without covers_qty are plain per-unit (or fixed). LOWEST figures are office-only.
-- Money stays ex VAT in the database; the phone shows inc VAT like the sheet.
alter table pricing_templates
  add column if not exists covers_qty numeric,      -- e.g. 8 (metres), 1 (room), 10 (m²); null = per unit
  add column if not exists extra_price numeric,     -- ex VAT per unit over covers_qty
  add column if not exists sheet_note text;         -- small print under the name on the sheet
alter table price_item_costs
  add column if not exists floor_price numeric,     -- lowest price ex VAT (never shown to the customer)
  add column if not exists floor_extra numeric;     -- lowest each-extra ex VAT
alter table quote_lines
  add column if not exists covers_qty numeric,
  add column if not exists extra_price numeric;

create or replace function quote_lines_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare item pricing_templates; q quotes; staff boolean := is_staff();
begin
  select * into q from quotes where id = NEW.quote_id;
  if q.engine = 'v2' then
    if q.sent_to_customer_at is not null and not staff then raise exception 'This quote has been sent and cannot be changed'; end if;
    if NEW.price_item_id is not null then
      select * into item from pricing_templates where id = NEW.price_item_id;
      if not staff then
        if item.unit_price is null then raise exception 'That item has no price yet - add it as Office to price'; end if;
        NEW.unit_price = item.unit_price; NEW.min_charge = item.min_charge; NEW.vat_rate = item.vat_rate;
        NEW.covers_qty = item.covers_qty; NEW.extra_price = item.extra_price;
        NEW.office_to_price = false;
      else
        NEW.unit_price = coalesce(NEW.unit_price, item.unit_price); NEW.min_charge = coalesce(NEW.min_charge, item.min_charge); NEW.vat_rate = coalesce(NEW.vat_rate, item.vat_rate);
        NEW.covers_qty = coalesce(NEW.covers_qty, item.covers_qty); NEW.extra_price = coalesce(NEW.extra_price, item.extra_price);
      end if;
    elsif not staff then
      if not NEW.office_to_price or coalesce(NEW.unit_price, 0) <> 0 then raise exception 'Items not on the price list must be added as Office to price'; end if;
    end if;
    if coalesce(NEW.quantity, 0) <= 0 then raise exception 'Quantity must be more than zero'; end if;
    if coalesce(NEW.unit_price, 0) < 0 and not staff then raise exception 'No discounts or negative lines'; end if;
    NEW.vat_rate = coalesce(NEW.vat_rate, 20);
    if NEW.covers_qty is not null then
      -- the sheet's maths: the price covers covers_qty; every unit over adds extra_price
      NEW.line_total = round(coalesce(NEW.unit_price, 0) + greatest(0, coalesce(NEW.quantity, 1) - NEW.covers_qty) * coalesce(NEW.extra_price, 0), 2);
    else
      NEW.line_total = greatest(round(coalesce(NEW.quantity, 1) * coalesce(NEW.unit_price, 0), 2), coalesce(NEW.min_charge, 0));
    end if;
  else
    NEW.line_total = round(coalesce(NEW.quantity, 1) * coalesce(NEW.unit_price, 0), 2);
  end if;
  return NEW;
end $$;
