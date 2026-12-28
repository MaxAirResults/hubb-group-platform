-- 027: prices are pounds and pence. Round anything with more decimals at the
-- door, so the phone's preview (integer pence) and the database agree exactly.
create or replace function round_prices() returns trigger language plpgsql as $$
begin NEW.unit_price = round(NEW.unit_price, 2); NEW.min_charge = round(NEW.min_charge, 2); return NEW; end $$;
drop trigger if exists pricing_templates_round on pricing_templates;
create trigger pricing_templates_round before insert or update on pricing_templates for each row execute function round_prices();
drop trigger if exists quote_lines_round on quote_lines;
create trigger quote_lines_round before insert or update on quote_lines for each row execute function round_prices();
-- Trigger order is alphabetical: quote_lines_guard_trg runs before quote_lines_round, so the guard
-- copies the (already rounded) list price and the round trigger is a no-op for list items. For office
-- prices typed by hand it rounds before the total is recalculated (the recalc trigger is AFTER).
