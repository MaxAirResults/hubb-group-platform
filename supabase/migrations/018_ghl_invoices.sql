-- 018: invoices raised in the app are mirrored into GHL Invoicing (the
-- customer gets GHL's own email/text with a Pay now link; GHL's paid status
-- flows back). These columns carry the GHL side.
alter table invoices add column if not exists ghl_invoice_id text;
alter table invoices add column if not exists ghl_invoice_number text;
alter table invoices add column if not exists ghl_sent_at timestamptz;
alter table invoices add column if not exists ghl_status text;
create index if not exists invoices_ghl on invoices (ghl_invoice_id) where ghl_invoice_id is not null;
