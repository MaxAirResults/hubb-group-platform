# HUBB Group — Operations Platform

One operations app for every HUBB division. GHL stays the sales pipeline; this
runs everything after the sale: jobs, dispatch, field reports, invoicing.

**Status: live.** Supabase database (RLS everywhere), Vercel serverless functions, GHL / Stripe / Xero integrations.
See docs/launch-readiness.md for the current state and the launch plan. A job can be raised, booked, attended, reported and
invoiced end to end. (Historical note: the first prototype kept state in the browser until Supabase
is wired in. "Reset demo data" on the sign-in screen puts it back.

```bash
npm install
npm run dev     # http://localhost:5174
```

## Where a job comes from

GHL is the sales platform. A job reaches this platform the moment it is
**booked** in GHL: the appointment webhook creates it here as *Booked,
unassigned*, carrying the GHL contact and appointment ids, and the office
puts an engineer on it. Everything after that — attending, the report, the
invoice, payment — lives here. A cron reconciler re-reads the GHL calendars
so a reschedule or cancellation in GHL can't be missed.

In the prototype, **Simulate a GHL booking** on the dashboard does what the
webhook will do.

## Try the whole cycle

1. Sign in as **Max**. Dashboard → **Simulate a GHL booking** → it lands under
   "Needs an engineer" → **Assign** someone.
2. Sign out, sign in as that engineer. Open the job → **I'm on site** → fill the
   **Leak Detection Report** → Submit.
3. Sign in as Max again. The job is under **Awaiting payment** — the system
   already raised the invoice (hours, gas, materials + 45%) and sent the
   payment link when the engineer submitted. **Simulate payment received**
   → the report goes out to the customer automatically and the job closes.

Other things to click: the division switcher (top of the sidebar), "All
divisions" as Max, **Divisions → Add a division** (the new one appears in the
switcher with its own board, rates and integration slots), Team → Add someone,
Rates → tap a rate to edit it.

Sign-in is email + password (the live app's screen, ported). Demo accounts —
these are seed values in `src/data/seed.js`, replaced by real Supabase auth:

| Email | Password | You see |
| --- | --- | --- |
| max@airresults.com | max-2026 | Group owner. Both divisions plus "All divisions". |
| office@hubbgroupltd.co.uk | keira-2026 | Office manager in both divisions. |
| dan@hubbgroupltd.co.uk | dan-2026 | Leak Detection engineer — the mobile field app. |
| ryan@hubbgroupltd.co.uk | ryan-2026 | Leak Detection engineer. |
| sophie@hubbgroupltd.co.uk | sophie-2026 | Property Care surveyor. |
| lewis@hubbgroupltd.co.uk | lewis-2026 | Property Care only — no switcher, he has one division. |

"Demo logins" under the sign-in form fills these in for you.

## Hours, pay and materials

**On-site time only.** "I'm on site" starts the clock; submitting the report
closes it with the hours the engineer confirms. That's what the customer is
charged for (£110/hr) and the only hours that count for pay. Travel isn't
recorded — it's neither billed nor paid.

**Engineer pay is a share of the invoice**, written as one pay item per job
the moment the engineer submits: **45%** of the on-site hours invoiced +
**50%** of the tracer gas invoiced + **100%** of materials at cost (capped —
figure to confirm). The report form shows the engineer what they'll earn
before they submit. The office's **Engineer pay** page groups pay items per
person per **calendar month** — engineers are paid on the **16th** for the
previous month, and every report must be in by the **1st** (a job counts in
the month its report was submitted; jobs attended but not submitted are
flagged so they don't silently miss the run). Approve the month, then mark
paid. The rules are set per division on the Rates page.

**Materials** are logged on the report at cost and go on the customer invoice
at cost **+45%**. The engineer gets the cost back; the 45% is the margin.

**Leak Detection has no office invoicing step.** The engineer submits; the
system raises the Xero invoice and sends the payment link. **The customer
paying is the trigger for everything after that**: the held report emails
itself to the customer, and the engineer's pay for the job is released into
the next pay run. Until then the office sees "Awaiting payment" and the pay
page shows the job under "Held — customer not paid". An engineer is never paid
for a job the customer hasn't paid for.

**Timesheets** (office, `/office/timesheets`) are monthly, one per person per
division. On the 1st at 7am the cron (`api/publish-timesheets`) publishes last
month's for everyone who recorded time (the owner gets an email); the office
can publish early. The rows are read live - the time entries behind the job
sheets and office corrections, plus non-job pay days - so the `timesheets`
table (migration 021) holds only the status: published → sent → confirmed or
queried. The office fixes hours through the day's crew edit (pay follows),
clock times and notes directly, then "Send to engineer" emails the PDF with a
link to `/field/timesheets`, where the engineer presses "Looks right" or says
what is wrong (the owner is alerted and the note shows on the office page).


## How it is put together

The four pillars from the build plan, as they show on screen:

1. **Division-scoped.** Every record carries `division_id`. In the real schema
   that column is enforced by row-level security.
2. **Per-division integrations.** `/office/integrations` — each division has
   its own Xero, GHL, Stripe and WhatsApp. The browser only ever sees
   "connected" and an account name, never a token.
3. **Shared core, division-specific forms.** One jobs table, board, schedule
   and invoice engine. The stages (`src/lib/status.js`), the report form and
   the rate card come from the division.
4. **Division switcher.** Owner sees everything; a single-division person gets
   no switcher at all.

## The seam that matters

```
src/data/seed.js      the rows, shaped like the planned tables
src/data/store.js     live state + every mutation (createJob, dispatchJob,
                      submitReport, raiseInvoice, …) — one Supabase call each
src/data/queries.js   division-scoped reads — one .eq('division_id', …) each
```

Pages only ever call `store` mutations and `queries` selectors. Wiring the
backend is replacing those bodies; no page changes. `AuthContext` is the same
deal for sign-in.

## Layout

```
src/
  data/        seed, store, queries — the backend stand-in
  context/     AuthContext (who you are), DivisionContext (which team)
  components/  switcher, job rows, dispatch modal, form + UI primitives, icons
  lib/         pipelines per division, dates, money
  pages/
    office/    dashboard, board, jobs, new job, job detail, schedule,
               rates, team, integrations, divisions
    field/     today, my jobs, job detail, profile
      report/  the Leak Detection report (schema + 7-step form)
```

## Also on the interface

- **Documents**: `/doc/report/:job` and `/doc/invoice/:job` are the customer's
  report and invoice as pages (Print / Save PDF); `/doc/pay/…` is an engineer's
  monthly statement. `/pay/:invoice` is the customer's payment page.
- **Invoices**, **Customers**, **Insights** (the month added up), **Settings**
  (document details + the five automatic message templates), a **Messages**
  tab on every job, and a notifications bell in both shells.
- Report form: photos per section (phone camera), dictation on the narrative
  boxes, engineer signature.

## Deliberate gaps

- The Leak Detection report is a first pass from the confirmed job cycle. It
  gets corrected against the real customer report once that's uploaded.
- Out-of-hours rate, materials mark-up, minimum charge and the engineers'
  real pay rates show as "to confirm" / demo figures rather than being guessed.
- Property Care exists to prove the switcher. It's built properly in Phase 4.
- Photos, signatures, PDFs, calls and messages are placeholders.

Backend plan: `docs/PHASE-1-PLAN.md`.

## Multi-day jobs

Each day on site the engineer submits a job sheet (hours, a summary of the work done, gas, materials, receipts) and says whether the job is complete or they are back another day. By default every day is invoiced the moment its sheet is submitted and the engineer's pay for that day is held until that invoice is paid. The office can switch a job to "One invoice at the end" (agreed with the customer) on the job page; nothing is then invoiced until the last day. Finishing a job needs the Leak Detection Report filed with its remedial works section complete. The report emails itself once the job is complete and every invoice on it is paid. Tables: `visits` (one per day), `jobs.invoice_each_day`, `invoices.visit_id`/`notes`, `pay_items.visit_id` (migration 011).

## Second engineer on site

The lead engineer (the one the job is assigned to) does the report and the job
sheet. On the day sheet they can pick a second engineer from the division and
put in their hours (defaults to the lead's). The customer is charged per
engineer per hour, so two engineers for 4 hours is two labour lines at the
hourly rate. The second engineer gets their labour share on that day as a
held pay item, released when the customer pays, the same as the lead. They
get no materials or tracer gas share and never need to touch the sheet or the
report. Migration 012 adds `visits.helper_id` / `helper_hours`, lets the lead
write and release the second engineer's pay item, and lets the second engineer
see the job they helped on. The office can also put a second engineer on the
job up front (Assign / Reassign dialog, `jobs.helper_id`, migration 013): the
sheet then starts with them picked, and they see the job in their own app with
a "you are the second engineer" card and no sheet or report to fill in.

Date and time inputs have `appearance: none` in `index.css` because iOS Safari otherwise sizes them to the native control and two in a row overlap.

## The engineer's job page on a multi-day job

Days on the job are listed under "Multi-day job" (day, date, hours, what was
done, invoice state). While on site the page ends with "End of day N - pick
one": **Job finished** or **Coming back another day**. Both open the day
sheet with that choice already made (`?end=finish` / `?end=continue`); the
sheet header reads "Day N - finishing the job" or "Day N - coming back". An
open clock always means a new day, even if a sheet was filed earlier the same
day. The "I'm on site" button reads "Start day N - I'm on site" from day 2.

## Job sheet detail (rates, gas, return visits, card receipts)

Hours go in by rate: rate 1 (standard, £110) and rate 2 (out of hours, £130,
from the rate card). Each is its own invoice line, for the lead and for the
second engineer (`visits.hours` / `ooh_hours` / `helper_hours` /
`helper_ooh_hours`). Tracer gas is counted by the bottle (`tracer_bottles`)
at the rate-card price per bottle, or the price the engineer puts on the sheet (`visits.tracer_price`, migration 015). The sheet has no second-engineer picker: the second engineer is whoever the office put on the job (Assign / Reassign, also available while on site); the lead only enters their hours or crosses them off for the day. The end-of-day choice is "Job finished" or
"Request a return visit": a return is only a request. The job goes back to
Booked with no scheduled date (so it leaves the schedule), the asked-for
slot sits in `jobs.return_date` / `return_time` and `return_requested` is
set. The office books it from the dashboard row, the job-page banner or
Assign / Reassign (dialog titled "Book the return visit", prefilled with the
request); booking sets the real date and clears the request. The engineer
sees "Return requested for ... - the office books it in" and cannot start
the next day until it is booked. Migration 016. Marking an invoice paid on the card
machine needs a photo of the card receipt, stored as a report photo with step
`card_receipt` (shown on the office invoice tab, kept off the customer
report). Migration 014.

## Office dashboard: needs your attention

The top of the office dashboard is two panels. "Needs your attention" is
`notificationsFor` (the same list as the bell): return visits requested (with
a "Confirmed with customer" button right there), bookings with no engineer
(Assign), overdue job sheets and overdue invoices. "Recently" is
`recentActivity`: the last 36 hours of activity-log lines that matter (sheets
in, invoices raised, payments taken, reports emailed, return visits
requested or confirmed, clock-ons, assignments), each linking to its job.
Nothing is marked read; an item goes when the thing is dealt with.

The job sheet opens as a return-visit sheet (`?end=continue`: "Return on /
At", no end-of-day question) or a finishing sheet (`?end=finish`) from the
two buttons on the job page, each with a one-line link to switch.

## Return visits and moves mirrored in GHL

When the office books a return visit or moves a GHL-booked job, the app calls
`/api/ghl-appointment` (office login only). A return visit creates a NEW
appointment on the same GHL contact, copying the original appointment's
calendar, length and owner, so GHL's own booking workflow sends the customer
the confirmation WhatsApp; the job then carries the new appointment id. A move
updates the existing appointment. Either way the job's activity log says what
happened, and if GHL refuses it logs "do it in GHL by hand" instead of
failing the save. The webhook recognises the new appointment as belonging to
the open job (same contact, a day on site or a return requested) rather than
creating a second job. Jobs booked by hand (no GHL contact) are left alone.

## Sending email: the division mailbox

Integrations page → Email (Gmail) → Connect: a Gmail / Google Workspace
address, an app password and a "send as" name. `/api/connect-email` checks
the login with Gmail and emails the person connecting it a test before
saving (secret stays server-side in `division_integrations`, provider
`email`, migration 017). The minute-by-minute `send-queued` cron then
delivers every queued email from it: invoices and reminders with the invoice
PDF attached (`api/_lib/pdf/invoice.js`), the report with the report PDF.
The report email goes from this mailbox (Leak: hello@hubbgroupltd.co.uk).

## Invoices go through GHL Invoicing

Decision (Max, 3 Nov 2026): Leak Detection keeps invoicing the customer
through GHL's own Invoices product, as the office always has. So when a
sheet raises an invoice on a job that came from GHL (it has a
`ghl_contact_id`), the app calls `/api/ghl-invoice` (`send`): it creates the
same invoice in GHL against the customer's contact - same lines, VAT tax,
business block, bank-details footer and sender copied from the division's
last GHL invoice and cached in `division_integrations.config.invoice_defaults`
(sender overridable via `config.invoice_from`, sending user
`config.invoice_user_id`) - and tells GHL to send it by email and text with
its Pay now link. GHL's number and status sit on our invoice
(`ghl_invoice_id/number/status/sent_at`, migration 018). The `send-queued`
cron (every minute) asks GHL about every open GHL invoice and, when GHL says
paid, settles ours server-side (`api/_lib/payments.js` = markPaid's twin:
pay released, report emailed). The other way round, "Mark as paid" or the
engineer's card-machine button records the payment on the GHL invoice
(`record_payment`). "Send reminder" on a GHL invoice sends it again from GHL.
A job with no GHL contact yet (booked by hand with no date) has its contact
created in GHL at invoice time, so every customer invoice comes from GHL; the
app's own invoice email template is not used. If GHL refuses, nothing goes
to the customer: the job log says so, the owner gets an alert, and "Send
reminder" on the Invoices page tries GHL again. The public pay page shows
bank details only (no card button of its own).

## November 2026 backfill (one-off)

The team kept working in GHL after go-live, so `scripts/backfill-november.py`
rebuilds November in the app from GHL Invoicing and the GHL calendars: a visit
and an app invoice per GHL invoice (linked by `ghl_invoice_id`, so the sync
keeps paid status current), pay items per engineer, engineers assigned from
the calendars, duplicate return-visit jobs merged, and jobs created for
customers invoiced in November but booked before the webhook existed. Dry run
by default; `--apply` writes. `scripts/backfill-engineers.json` names the
engineer where GHL cannot tell us and splits two-engineer days. The plan it
printed is in `scripts/backfill-november-plan.txt`.

Two webhook changes came out of it: a booking moved onto an engineer's own
calendar assigns that engineer, and any further appointment for a customer
whose job is still open is treated as a return visit on that job rather than
a new job (the GHL config maps each engineer calendar to their profile).

## Telling the engineer, and telling the office

**Engineers are not texted or emailed.** They work from the app (Today, My
jobs, the bell), and the office posts the day's run in the engineers'
WhatsApp group: the dashboard's **Run sheet** card shows today's or
tomorrow's jobs as one line per engineer, postcodes and times, with a Copy
button (`runSheet` in queries). The per-engineer email + GHL text alerts
exist in the code (`api/_lib/notify.js`, `notifyEngineer` in the store and
`api/_lib/jobs.js`) but are off unless a division's `company.engineer_alerts`
is `true`.

**The office is told when something needs a person.** `api/daily-digest.js`
runs every morning (06:30 UTC) and emails the group owner(s) a plain list:
messages that failed, anything the app "could not" do (GHL invoice not sent,
payment not recorded), jobs in the next two days with no engineer, past jobs
with no job sheet, on-site jobs with no sheet, invoices unpaid 14+ days. It
sends nothing when there is nothing. A failed GHL invoice send or payment
record also emails the owner straight away (`alertOwner`). `?dry=1` shows the
text without sending.

## Jobs booked by hand go into GHL

A job created in the app (New job) is mirrored into GHL as soon as it is
saved: the customer is found or created as a contact (by phone/email), the
job description is written to the contact's Job Description field, and an
appointment is booked on the engineer's calendar if one is assigned and
mapped, else the Customer Bookings calendar (`api/ghl-appointment.js`, mode
`create`). GHL then sends its own confirmation and the invoice later goes
through GHL Invoicing like any other. The contact id is saved before the
appointment exists, so the webhook callback links to the job instead of
creating a duplicate.

## Days that are not jobs

Engineer pay -> **Add a day** (division admin): training, yard, travel or
other, for anyone on the field team, at their day rate by default or any
amount. It is a pay item with no job (`api/pay-day.js`, migration 020 makes
`pay_items.job_id` nullable and adds `note`), due straight away, in the month
it happened, and it shows on the statement as "Training day (not a job)".
Removable while still due.

## People who work across both teams

Membership is per division, but putting someone on a job is not limited to
their own team. Every crew picker (assign an engineer, second engineer, edit a
day) lists this division's field staff first, then field staff from the other
active teams labelled with their team ("Harvey Huxter-Holland (day rate) ·
Property Care"). Picking someone from another team adds them to this division
as field staff automatically (`ensureMember` in the store; the same in
`api/edit-visit.js`), so row-level security lets them see the job and they
appear on this team's list from then on. The field app's Today and My jobs
show a person's jobs from every team they are on, with a team tag on jobs
outside the team they are currently viewing. Admins of both divisions (e.g.
Francesca) switch between them with the division switcher.

## Crew & pay on a job

Every job page (time-and-materials divisions) has a **Crew & pay** card under
the days on site: each person on each day with their hours at rate 1 and
rate 2, gas, and what that day pays them (held / due / approved / paid), then
per-person totals and the job as a whole - charged to the customer ex VAT,
crew pay, materials at cost, and what stays with HUBB.

**Edit** on a day (group owner or division admin; also "Add second engineer"
in the days table) opens the day: the lead and their hours at both rates, a
second person and theirs, and how the second person is paid for that day -
an engineer's share of their hours, or a **labourer's flat day rate** (the
rest of the labour charge stays with HUBB). `api/edit-visit.js` rewrites the
day's time entries and pay items; the customer's invoice is untouched.
Refused once any pay for the day has been approved or paid.

A person's normal basis lives on their account (Team -> Edit account -> "How
they are paid": share, or day rate with the £ figure). The engineer's job
sheet uses it automatically: a labourer picked as second engineer gets their
day rate, not a share. Migration 019 (`profiles.pay_type/day_rate`,
`visits.helper_pay_type/helper_day_rate`, `pay_items.kind`).

## Cancelling and removing a job

**Cancel job** (job page, office) takes a job off the schedule, the engineers'
Today list and the dashboard; it stays under the Cancelled filter on Jobs. A
cancellation in GHL does the same thing on its own, as long as the appointment
is actually cancelled there (the webhook listens to every appointment status
change on the Customer Bookings calendar). A job that has already been invoiced
is not cancelled by GHL, just noted in its activity.

**Remove from the system** appears on a cancelled job for the group owner or a
division admin, for wrong bookings, duplicates and tests. It deletes the job and
everything attached to it (visits, time, materials, photos, invoices, pay,
messages, activity) through `api/delete-job.js`. A job with a paid invoice
cannot be removed.

## Editing someone's account

Team → the person → "Edit account": name, login email, mobile, a new
password (the office tells them), their role in each division, and a "Can
sign in" switch (group owner only) for when someone leaves. Login changes go
through `/api/update-user` (auth admin: email, password, ban), profile and
membership changes through the normal tables. Group owner edits anyone; a
division admin edits people in their division but never the owner.

## Email signature

Every email the platform sends from the division mailbox ends with the
entity's signature (`api/_lib/signature.js`, generated from
~/Desktop/email-signature-assets): HUBB Group logo, "HUBB Group <division>",
legal entity, T/E/W line, address, the accreditation badges that entity
actually holds, and the registered-company footer. Images travel as CID
attachments so they always show. Badge sets are keyed by legal entity:
Maintenance Ltd = CHAS, SSIP, NADC, WaterSafe, WIAPS. Property Care Ltd holds
Federation of Damp + BDMA instead and must never show the five above (add its
set when that division goes live). Details come from Settings → company.

## Property Care works (Dec 2026)

The Property Care team in this app is the WORKS, not the surveys: surveys,
quotes, guarantees and the deposit/balance invoicing stay in the survey app
(hubb-survey.vercel.app). `api/pc-sync.js` (cron every half hour, and the
"Sync from survey app" button on the board) reads the survey app's database
(`PC_SUPABASE_URL` / `PC_SUPABASE_SERVICE_KEY`) and creates a works job here
for every accepted quote: customer, address, the accepted scope lines
(`jobs.scope`), the value, the surveyor's materials estimate (as `materials`
rows with `status = to_order`), owner = Lewis, linked by `jobs.pc_job_id`.
Stage changes here are written back to the survey app's `pipeline_stage`;
paid/lost there mirror back here. Migration 023.

Pipeline (`src/lib/status.js` property_care): Accepted - plan it → Materials
to order → Works booked → In progress → Snagging → Works complete → Paid.
Job page (`WorksPanel.jsx`): stage, owner, start + days on site (the job sits
on every day it runs on the schedule and the crew's Today - `jobOnDay`),
crew, next action, progress, value; scope lines; materials list with
to order / ordered / delivered / on site; the crew's day-by-day log.
`/office/materials` = everything still to get across the team. Hand-booked
works start at Accepted (`NewJob` in works mode: no time slot, days on site).

Crew (`FieldJobDetail` works view): scope, materials status, Start the job
(clock on → In progress), End of day → `WorksDaySheet` (hours, what got done,
percent, photos, anything bought, job finished). `submitWorksDay` writes the
visit, time entries, materials bought (reimbursed in full) and a pay item at
the person's day rate when they have one (`profiles.pay_type = day_rate`);
no customer invoice. The morning digest (`daily-digest`) goes to division
admins too and lists works with no start date, materials not on site for jobs
starting within 7 days, no crew booked, no day logged, and jobs untouched for
5 days.

## Surveys section (the former survey app, merged Dec 2026)

`~/hubb-survey-platform` was lifted into this app: its screens live under `src/pc/` (routes `/pc/admin`, `/pc/surveyor`, `/pc/engineer`), its server routes under `api/_pc/h/*` behind one function `api/pc/[name].js`, its tables in this database (migration 024; `profiles` → view `pc_profiles`, `counters` → `pc_counters`, `settings` → `pc_settings`), its files in bucket `survey-files`. Roles come from Property Care membership (`auth_role()`, `is_staff()`); a group owner is `owner`. `scripts/import-pc.py` copies data from the old project (idempotent, ids preserved, profile ids remapped by email/name); run `--only tables` then `--only files` for a top-up, `--only verify` to compare counts.

Price list + on-site quote generator (migration 025/026): `pricing_templates` extended (description = name, specification = plain line), `price_categories`, `price_item_costs` (admin/owner only, enforced by RLS), `price_history` (trigger). Quotes with `engine='v2'` are built in `src/pc/pages/surveyor/quote/QuoteV2.jsx`; the database guards (`quotes_guard`, `quote_lines_guard`, `quote_recalc`) copy list prices onto lines, block price edits by surveyors, require approval over `pc_settings.quote_signoff_limit` (null = always), block sending with "office to price" lines, and total per line with minimum charges and per-line VAT. Server actions in `api/_pc/h/send-quote.js` (submit / send / respond); an accepted quote becomes a works job via `api/_lib/worksFromSurvey.js`.

Cutover checklist (old app → this one): set the real secret values in Vercel (STRIPE_SECRET_KEY, STRIPE_SURVEY_PRICE_ID, XERO_CLIENT_ID/SECRET, XERO_PAYMENT_ACCOUNT, ANTHROPIC_API_KEY, VAPID_*, AGENT_*, PC_GHL_WEBHOOK_SECRET, GMAIL_APP_PASSWORD or connect the mailbox on Integrations) - the copies made with `vercel env pull` were `[SENSITIVE]` placeholders; flip `FREE_ONLY_UNTIL_CUTOVER` in `api/_pc/lib/ghlConfig.js`; top-up import; move the `/api/pc/cron-brain` and `/api/pc/reconcile-bookings` crons back into `vercel.json`; point the GHL booking webhook, Stripe webhook and Xero redirect at `/api/pc/*` here; reconnect Xero; redirect `hubb-survey.vercel.app`; keep the old Supabase project read-only for a year (signed quote links). Until then `api/pc-sync.js` still mirrors accepted paid quotes from the old database.
