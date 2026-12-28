-- 009 - the engineer takes payment on the card machine and marks the job paid
-- on site. That releases the held report and their own pay item. Tighten to
-- a server function once payments reconcile against Xero/Stripe.
create policy "pay_engineer_release" on pay_items for update to authenticated
  using (profile_id = auth.uid() and assigned_to_me(job_id) and status = 'held')
  with check (profile_id = auth.uid() and status in ('held','due'));
