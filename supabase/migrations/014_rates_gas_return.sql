-- 014 - job sheet detail. Hours split by rate (rate 1 standard, rate 2 out
-- of hours) for the lead and the second engineer; tracer gas by the bottle;
-- a return visit the engineer requests and the office confirms with the
-- customer. Card-machine receipts are report_photos with step 'card_receipt'.
alter table visits add column if not exists ooh_hours        numeric not null default 0;
alter table visits add column if not exists helper_ooh_hours numeric not null default 0;
alter table visits add column if not exists tracer_bottles   int     not null default 0;
update visits set tracer_bottles = 1 where tracer_gas and tracer_bottles = 0;
alter table jobs add column if not exists return_requested boolean not null default false;
