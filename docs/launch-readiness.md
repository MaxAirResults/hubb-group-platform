# Launch readiness, 29 Dec 2026

Three audits (security, speed, function) over the whole platform, Leak Detection and Property Care, plus a hands-on check. Verdict first, then the lists.

## Verdict

The platform does the job: every Property Care journey runs end to end, and the Leak Detection journey from booking to paid runs in code. It is not ready for 12 people to live in all day. Three things stand between today and launch, in this order:

1. **Security holes that a staff member could walk through** (one critical, three high). About a day.
2. **Speed on phones.** One 1.9 MB bundle, a 17-table reload every 30 seconds, blocking spinners, no installable app shell. 20 to 25 hours takes it from "works" to "feels instant".
3. **Leak Detection housekeeping.** 35 past jobs stuck at Booked with no way to close them, a dead public pay link, two pasted bugs. A day.

Then data import, then launch. Realistic: **two focused weeks of build, then a one-week pilot with 3 users, then everyone.**

## Security (must fix before launch)

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | Critical | Any signed-in user can update their own `profiles` row with no column limits: set `is_group_owner`, own `day_rate`, `active`. | Column-level grant: only `last_division_id`, `phone`, `full_name` updatable by self. |
| 2 | High | Xero OAuth callback does not verify `state`; `connect` is unauthenticated. Someone could point invoicing at their own Xero. | Require staff on connect, store and check state. |
| 3 | High | Surveyors/engineers can update any column on their own job (`payment_received_at`, fee, stage, reassignment). | `with check` plus a trigger that blocks those columns for non-staff. |
| 4 | High | Engineers can insert/alter their own invoices and pay items ("tighten later" policies still live). | Move to server handlers, drop the four policies. |
| 5 | Medium | Stripe webhook not signature-checked (safe against forgery, open to hammering). | `constructEvent` with the webhook secret. |
| 6 | Medium | WhatsApp command channel gated by a URL secret and a body phone number. | Header secret + GHL signature. |
| 7 | Medium | `price_floors` and `division_integration_status` views, and the number RPCs, probably callable by `anon`. | Revoke from anon/public. |
| 8 | Medium | Pay rates and contacts of colleagues visible to peers via `profiles_select`. | Pay columns to an admin-only table. |
| 9 | Medium | Access tokens in query strings for PDF endpoints and crons. | Header-only. |
| 10 | Medium | No CSP / frame / content-type / referrer headers. | One headers block in vercel.json. |
| 11 | Medium | Anyone signed in can insert notifications or audit rows for anyone. | `user_id = auth.uid()` checks or server-only. |

Already good: RLS on every table, pricing and approval enforced in triggers, storage scoped by path, every API handler authenticates, no secrets in the client, `.gitignore` clean.

## Speed (what makes it feel instant)

| # | Change | Effort | Effect |
|---|---|---|---|
| 1 | Code-split by role and route; load PDF engines only when generating | 3-4 h | First load 550 KB → ~150 KB gzip |
| 2 | Stop the 17-table reload every 30 s, on focus, and after every write; patch in memory, realtime channel | 6-10 h | Idle load gone, writes feel instant |
| 3 | Cache the surveys section between visits; render then revalidate | 3-4 h | No spinner entering Property Care |
| 4 | Installable app: link manifest, app-shell service worker, correct name and icons | 2-3 h | Opens like an app, no white screen offline |
| 5 | Vercel functions in London (`regions: ["lhr1"]`) | 10 min | Every API call ~150 ms faster |
| 6 | Offline survey drafts (autosave currently drops silently) | 4-6 h | No lost work in poor signal |
| 7 | Optimistic updates and skeletons instead of spinners | 4 h | Perceived speed |
| 8 | Customer page: query by contact, not all surveys | 1-2 h | |
| 9 | Batch signed photo URLs; smaller PDF embeds | 2-3 h | |

The database is not the bottleneck at this size. The client boot pattern is.

## Function (Leak Detection and group)

Works end to end: GHL booking → job → assign (mirrored to GHL) → engineer app (on site, job sheet, leak report) → invoice via GHL → paid → report emailed → engineer pay.

Must fix:
1. No office action to close a past Booked/On site job (done in GHL, no-show, cancel). 35 jobs stuck; the digest nags about them daily. Add "Close job" with reasons and a one-off clean.
2. Public `/pay/<number>` link is written on every invoice and pushed to GHL, but the page needs a login to load data, so customers see "link not valid".
3. Dashboard surveys snapshot is inside a demo-only button (pasted JSX) so never renders live.
4. Divisions "add" missing an `await`, passes a Promise on.
5. Push notifications only register from Property Care Settings; none for Leak Detection.
6. Dead links to the old survey app (Board "Sync from survey app", WorksPanel, Users), and `pc-sync` with no cron. Remove.
7. Engineer alert emails are behind a flag nothing turns on.
8. Hardcoded GHL field ids for Leak Detection; break for Drainage.
9. No CSV import. Leak history needs jobs, visits, invoices, pay items; `scripts/backfill-november.py` is the template.

## Distribution: App Store or not

Recommendation: **installable web app (PWA), not the App Store**, for now.
- Same code, installs from Safari/Chrome to the home screen, full screen, own icon, works offline for the shell, push notifications on iOS 16.4+.
- No Apple review, no 1 to 2 week delays per update, no £79/yr developer account, no separate codebase. Deploys reach every phone instantly.
- The App Store adds nothing for 12 internal users except friction. If a store listing is ever wanted for customers, wrap the same app (Capacitor) later; nothing built now is wasted.
- What makes it feel like a "real app": the PWA work above (items 1 to 7 in Speed), a custom domain (app.hubbgroupltd.co.uk), consistent branding (manifest still says "HUBB Property Care Survey"), and no spinners.

## Also before launch

- **Source code lives only on one Mac and Vercel.** No git remote, 63 uncommitted changes. Push to a private GitHub repo today.
- Custom domain and a staging deployment (preview branch) so fixes are tested before everyone sees them.
- Supabase: enable daily backups (Pro has PITR), turn on email confirmation / strong password policy, check auth rate limits.
- Error monitoring (Sentry or Vercel logs alerts) so failures surface before users report them.
- Delete `api/_pc/h/cutover.js` and `api/pc-sync.js`.

## Order of work

Week 1: security 1-4 (day 1), git remote + staging + headers (day 1), speed 1, 4, 5 (days 2-3), speed 2-3 (days 4-5).
Week 2: Leak Detection fixes 1-6, speed 6-7, import script, data load, branding + domain.
Week 3: pilot with 3 users (one office, one surveyor, one engineer), fix what they hit, then everyone.


## Done 29 Dec (security)
Items 1-5, 7-11 fixed (migrations 038-040, headers, lhr1, Xero state, Stripe signature when `STRIPE_WEBHOOK_SECRET` is set, pay privacy, PDF auth by header, old endpoints deleted). Engineers keep card-machine payments. Item 6 (WhatsApp command channel): server accepts the secret as an `x-agent-secret` header; the GHL workflow "New Workflow : 1791906425995" still sends it in the URL until its webhook action is edited to use a header.

## Done 29 Dec (speed)
Code-split by page (entry 268 KB, 86 KB gzip; was 1.9 MB). Installable app: manifest linked, Apple meta, precached shell service worker (push kept). Realtime channel replaces the 30-second poll; one coalesced reload; focus refresh only after a minute away. Signed photo URLs cached. Property Care section renders from the last data instantly and refreshes behind. Customer page fetches only its own records. Functions in London. Measured on the live site: page load 589 ms, 211 KB transferred.
Still to do: offline survey drafts, optimistic updates and skeletons, smaller PDF embeds, dynamic import of the PDF engines inside pages.

## Done 29 Dec (Leak Detection)
Close job with a reason (completed in GHL / no show / booked in error / customer cancelled) from the office job page; new Closed stage. Dead Raise invoice and Send to customer buttons removed; the dead public pay link is no longer written on invoices (GHL sends its own). Dashboard surveys snapshot bug and Divisions await bug fixed. Engineer alert emails now have a switch in Settings. GHL job-description field ids read from the division's GHL config with the old ids as fallback. Notifications on/off card for engineers (Profile) and the office (Settings). README updated.
Still to do: bulk clean of the past-dated Booked jobs (script ready, needs approval), CSV import for leak history, hardcoded ids into config for Drainage when it starts.

## Done 29 Dec (Leak Detection data import)
December history imported from GHL Invoicing with scripts/backfill-november.py (now takes --from/--to and --hold-pay): 51 invoices, 4 jobs created for customers booked before the webhook, 2 duplicate bookings merged, 36 jobs set to Paid or Awaiting payment with one visit per invoice. Every imported engineer pay line is HELD until the office confirms who did each day: see docs/leak-import-december-review.md (46 items, mostly two-engineer days and materials without receipts). The dead /pay link is no longer written on imported invoices.

## Done 29 Dec (speed round two)
Survey autosave and the free survey sheet now queue their saves on the phone when there is no signal and send them when it returns (the quote already did). The surveyor's job list is cached on the phone, so Today opens instantly and still shows when offline. Skeleton placeholders instead of spinners on Today, All jobs and the job page. PDF engines load only when a PDF is built: the quote page is 37 KB, the survey sheet 15 KB. Report photos embed at 1200 px, so PDFs are about half the size.
Still to do: optimistic updates in the office app (writes feel instant), smaller first chunk by trimming the shared index.

## Done 29 Dec (branding and domain)
app.hubbgroupltd.co.uk attached to the Vercel project and set as the production alias (the vercel.app address keeps working). DNS at LiveDNS still needs the CNAME. Emailed links read PUBLIC_APP_URL (to set once the domain resolves). Page titles per area. Install guide for the team: docs/install-guide.md. Icons: yellow H on black (maskable variant skipped, no image library on this Mac).
After DNS: add the domain to Supabase Auth redirect URLs, set PUBLIC_APP_URL, add the Xero redirect URI for the new domain.

## Done 31 Dec (engineer walkthrough, Leak Detection)
Signed in as a throwaway test engineer and ran a real job end to end on production: Today → job → I'm on site → six-step Leak Detection Report with signature → Day 1 job sheet → invoice raised (INV-LD-0134, pushed to GHL Invoicing and sent) → pay held until the customer pays. Everything worked once one bug was fixed: the new Content Security Policy blocked the signature upload (data: URLs) and the Google font. CSP widened for data/blob connections, fonts and workers. Test job, invoice (voided in GHL), GHL contact and test user all removed afterwards.
Fixed the same day: the leak report, the leak job sheet and the works day sheet now keep their answers (and the step you were on) on the phone for 3 days, so a reload or lost signal mid-way loses nothing. Cleared on submit.
## Done 31 Dec (Property Care crew view)
Works jobs from a survey now show the crew a "From the survey" card (plan agreed on the order form: start, days, guarantee, notes; cause, findings, recommendation; room readings; sketch and photos, tap to enlarge) and an "Ask the office" box (Materials / Question / Problem / Customer wants extra) that creates a To do for the job owner and notifies the office. Served by /api/pc/crew so crews can read the survey pack without Property Care survey permissions.
