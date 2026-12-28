# Database

Run each file in `migrations/` in order in Supabase → SQL Editor, on a NEW
project (nothing is shared with the live Property Care app).

| File | What it creates |
| --- | --- |
| 001_divisions_auth.sql | divisions (with billing + pay rules), profiles, division_members, the RLS helper functions, the two seed divisions |
| 002_jobs_core.sql | jobs, time_entries, materials, leak_reports, report_photos, invoices, pay_items, rate_cards, activity, counters + `next_number()`, all RLS |
| 003_integrations.sql | division_integrations (service-role only) + the status view the office sees |
| 004_storage.sql | policies for the `hubb-files` bucket — create the bucket (private) before running |

Then create the first user in Authentication → Users, and insert their
profile with `is_group_owner = true`:

```sql
insert into profiles (id, full_name, email, is_group_owner)
values ('<auth user id>', 'Max', 'max@airresults.com', true);
```

## The rules the schema encodes

- Every business row has `division_id`; RLS enforces membership
  (`division_members`) underneath the app's switcher.
- Office (`admin`/`manager`) sees the division's rows; an engineer sees only
  jobs assigned to them and what hangs off those jobs.
- Jobs arrive **Booked** from the GHL webhook (`ghl_appointment_id` is unique).
- `time_entries` are on-site time only.
- `invoices` are raised by the system on submit (`auto = true`), through the
  division's own Xero (`division_integrations`).
- `pay_items`: one per submitted job, `held` until the customer pays, then
  `due` with `earned` = the customer-paid date → which month's 16th run.
- `leak_reports.sent_at` is set by the payment webhook, never by hand.
