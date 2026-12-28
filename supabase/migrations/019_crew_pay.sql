-- 019: crew & pay. A person is paid a share of the day (engineers) or a flat
-- day rate (labourers - the rest of the labour charge stays with HUBB). The
-- day records which it was for the second person, and a pay item says which
-- kind it is.
alter table profiles add column if not exists pay_type text not null default 'share' check (pay_type in ('share','day_rate'));
alter table profiles add column if not exists day_rate numeric;
alter table visits   add column if not exists helper_pay_type text;
alter table visits   add column if not exists helper_day_rate numeric;
alter table pay_items add column if not exists kind text not null default 'share';
