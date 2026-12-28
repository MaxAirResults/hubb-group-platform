-- Migration 14: 50% survey-fee credit line
-- Adds a flag so the "50% survey fee credit" line can be identified (kept out of
-- the IBG 10% base and the guaranteed-value calc). The credit itself is a normal
-- quote_line with a negative unit_price, so it reduces the subtotal and VAT like
-- any deducted line.

alter table quote_lines
  add column if not exists is_survey_credit boolean not null default false;
