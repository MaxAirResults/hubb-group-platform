-- 029: the paper Survey Sheet and Order Form, in the app.
alter table survey_data add column if not exists sheet jsonb not null default '{}'::jsonb;   -- free survey sheet ticks and notes
alter table survey_data add column if not exists customer_signature text;                    -- data URL
alter table survey_jobs add column if not exists customer_type text;                          -- homeowner | landlord | tenant | other
alter table survey_jobs add column if not exists wall_type text;                              -- solid | cavity | timber_frame

create table if not exists quote_orders (
  quote_id uuid primary key references quotes(id) on delete cascade,
  job_id uuid not null references survey_jobs(id) on delete cascade,
  order_number text unique not null,
  customer_type text, works_address text,
  est_start date, est_days int,
  guarantee text[] not null default '{}',          -- 10yr | 20yr | ibg
  deposit_method text, deposit_paid numeric,       -- card | bank | cheque | cash
  discount numeric not null default 0, discount_reason text,
  start_early boolean not null default false, start_early_signed_at timestamptz,
  customer_signature text, customer_print_name text,
  surveyor_signature text, surveyor_print_name text,
  signed_at timestamptz, pdf_path text, notes text,
  created_by uuid references profiles(id), created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table quote_orders enable row level security;
drop policy if exists quote_orders_all on quote_orders;
create policy quote_orders_all on quote_orders for all to authenticated using (owns_job(job_id) or is_staff()) with check (owns_job(job_id) or is_staff());

-- No discounts from the surveyor's phone; only the office can enter one.
create or replace function quote_orders_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  NEW.updated_at = now();
  if TG_OP = 'INSERT' then NEW.created_by = coalesce(NEW.created_by, auth.uid()); end if;
  if coalesce(NEW.discount, 0) <> 0 and not is_staff() and auth.uid() is not null then raise exception 'Only the office can apply a discount'; end if;
  return NEW;
end $$;
drop trigger if exists quote_orders_guard_trg on quote_orders;
create trigger quote_orders_guard_trg before insert or update on quote_orders for each row execute function quote_orders_guard();

create or replace function next_order_number() returns text
language plpgsql security definer set search_path = public as $$
declare yr text := to_char(now() at time zone 'Europe/London', 'YYYY'); key text := 'order_' || yr; n int;
begin
  insert into pc_counters (name, value) values (key, 0) on conflict (name) do nothing;
  update pc_counters set value = greatest(value, 99) + 1 where name = key returning value into n;
  return 'ORD-' || yr || '-' || lpad(n::text, 4, '0');
end $$;
