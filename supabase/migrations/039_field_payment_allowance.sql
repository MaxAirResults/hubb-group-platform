-- 039: engineers can still take a card-machine payment on site. That is the one way a non-office
-- user may mark an invoice paid, and their held pay may move to due only once that invoice is paid.
create or replace function invoices_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(NEW.division_id) then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.status not in ('draft','raised') then raise exception 'Only the office can mark an invoice paid'; end if;
  if TG_OP = 'UPDATE' and OLD.status = 'paid' then raise exception 'A paid invoice cannot be changed'; end if;
  if TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status and NEW.status not in ('draft','raised') then
    if not (NEW.status = 'paid' and NEW.paid_via = 'card_machine' and assigned_to_me(NEW.job_id)) then raise exception 'Only the office can mark an invoice paid (card machine payments excepted)'; end if;
  end if;
  if TG_OP = 'UPDATE' and (NEW.total is distinct from OLD.total or NEW.subtotal is distinct from OLD.subtotal) and OLD.status <> 'draft' then raise exception 'Invoice amounts are set by the office once raised'; end if;
  return NEW;
end $$;
create or replace function pay_items_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_division_staff(NEW.division_id) then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.status <> 'held' then raise exception 'Pay is released by the office or by payment'; end if;
  if TG_OP = 'UPDATE' and NEW.status is distinct from OLD.status then
    if not (OLD.status = 'held' and NEW.status = 'due' and exists (select 1 from invoices i where i.job_id = NEW.job_id and i.status = 'paid' and (NEW.visit_id is null or i.visit_id is null or i.visit_id = NEW.visit_id))) then
      raise exception 'Pay is released by the office or by payment';
    end if;
  end if;
  if TG_OP = 'UPDATE' and (NEW.total is distinct from OLD.total or NEW.profile_id is distinct from OLD.profile_id) then raise exception 'Pay amounts are set by the office'; end if;
  return NEW;
end $$;
