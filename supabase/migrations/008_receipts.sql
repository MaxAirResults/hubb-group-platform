-- 008 - receipts are photos on the sheet step (internal: never on the customer report)
alter table report_photos drop constraint if exists report_photos_step_check;
alter table report_photos add constraint report_photos_step_check
  check (step in ('site','works','assessment','origin','repairs','receipts'));
