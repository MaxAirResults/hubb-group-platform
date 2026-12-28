-- 022: splitting a day between two people. The second person's share of the
-- gas pay (0-100, half each = 50), and who paid for each material so the
-- reimbursement goes to them.
alter table visits add column if not exists helper_gas_pct numeric not null default 0;
alter table materials add column if not exists paid_by uuid references profiles(id);
