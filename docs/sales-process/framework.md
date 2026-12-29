# Property Care sales process: framework (draft 1, 29 Dec 2026)

The rule that makes it scale: **GHL owns the lead until a survey is booked. The app owns the job from booking to paid. Every stage change in the app is pushed back to GHL as a stage and a tag, so GHL stays the marketing and reporting layer without anyone retyping anything.**

## The six stages and who owns each

| # | Stage | Where | Owner | Goal | Exit |
|---|---|---|---|---|---|
| 0 | Lead | GHL | Office (setter) for paid, David for free Meta leads | Get a survey in the diary | Booking on a GHL calendar |
| 1 | Booked | App (created by the reconciler within the hour) | Assigned surveyor | Turn up prepared, fee paid for paid surveys | Survey date arrives |
| 2 | Survey | App on the phone | Surveyor | Sheet, photos, sketch, quote on site (free) or report + quote (paid) | Quote sent |
| 3 | Close | App (To do, quote, order form) + phone | **Surveyor first**, team second | Order form signed, deposit taken | Won or Lost with a reason |
| 4 | Handover | App (works job made from the order) | Lewis | Scope, dates, crew, materials | Works booked |
| 5 | Deliver and collect | App (works, invoices, Xero) | Lewis + office | Done, balance paid, review, guarantee | Paid |

GHL mirror at each exit: 1 → Booked, 2 → Surveyed/Quoted, 3 → Won/Lost, 5 → tag `works-complete`. Tags: `free-survey`/`paid-survey`, `source:*`, `surveyed`, `quoted`, `customer`, `works-complete`, `lost`, `homeowner`/`landlord`/`tenant`.

## Stage 0, Lead (GHL)

- Sources: Meta forms (free survey), Google calls and the landing page form (paid), referrals, past customers.
- Setter's only job: book the survey. Scripts and objections live in GHL and the SOPs, not the app.
- Chasing 1-3 is the setter's working list. A lead with no answer after Chasing 3 goes to Lost with tag `lost` (win-back list later).
- Self-booked free surveys get a confirm call (existing workflow). Booking confirmations and reminders are GHL's (existing).
- Hand-off to the app is automatic: the booking appears as a job, assigned by calendar (Free Home Survey → David). Paid bookings land unassigned and the office assigns a surveyor.

## Stage 1 to 2, Booked and Survey (app)

- Surveyor sees today's jobs, customer details, GHL notes, and the price sheet offline.
- Paid: fee link requested from the job (per-job price), report written in the app.
- Free: survey sheet, photos, sketch, quote built on the phone from the price sheet, sent or signed on the doorstep.
- Exit is automatic: sending the quote moves the job to Quoted.

## Stage 3, Close (surveyor first, team second)

This is the stage that needs the most structure because it is where the money is and where the hand-off between people happens.

Proposed cadence (to confirm):
- Day 0: quote sent on site or same day. Surveyor asks for the order on the doorstep when they can.
- Day 2: surveyor calls or WhatsApps. Logged in the app (task done, note).
- Day 5: surveyor's second touch.
- Day 7: if still open, the quote appears on the team's "help close" list. Max or Lewis can take it. Whoever speaks to the customer logs it on the job so the surveyor sees it.
- Day 21: still open goes to Lost with a reason (price, timing, went elsewhere, no answer, not needed) unless someone parks it with a date.

Pricing authority: list price on the phone. Down to the lowest price without asking. Below lowest needs Lewis, as an "ask for approval" from the quote so the answer is recorded.

Exit: the order form (deposit, start window, signatures) is the only way to Won. Lost needs a reason. Both mirror to GHL.

## Stage 4, Handover (app)

Lewis gets a works job made from the order automatically, carrying scope lines, sketch, photos, notes, deposit, guarantee, estimated start and days. A short handover checklist on the works job (access, parking, materials, customer expectations) stops the surveyor and Lewis speaking twice. The surveyor stays the customer's named contact until the works start.

## Stage 5, Deliver and collect (app)

Works stages, day logs, completion, balance invoice via Xero, paid. Then the review request and guarantee issue, and `works-complete` on the GHL contact.

## Scaling the sales team

Roles, not people:
- **Setter** (office): owns Stage 0. Measured on booked surveys per lead and show rate.
- **Surveyor-closer** (David's model): owns Stages 1 to 3. Measured on surveyed-to-quoted, quoted-to-won, average order, days to close.
- **Closer support** (Max, Lewis): Stage 3 from day 7. Measured on rescued quotes.
- **Delivery lead** (Lewis): Stages 4 and 5.

Adding a surveyor means: GHL user, GHL calendar for their patch, app profile, price sheet on their phone, the same follow-up cadence. Nothing else changes.

What the app needs to show to run this:
1. Per surveyor: "My quotes to chase" with days since sent and last touch.
2. Team: "Help close" (day 7+) list.
3. Conversion and value per surveyor per month (Insights).
4. Lost reasons.
5. Ask-for-approval on below-lowest pricing.
6. Handover checklist on the works job.
7. Pay: commission per surveyor if that is the plan (the Pay hub already does engineer pay for leak detection).

## Already built, as of today

Booking → job by reconciler; survey sheet, photos, sketch; price sheet and quote generator; order form → works job; GHL mirror and tags; manual To do; Xero deposit and balance; daily digest.

## Not built

Items 1 to 7 above, per-surveyor GHL calendars, lost reasons, the day 7 team hand-off, commission.

## Questions for Max

1. Stage 0 owner: is the office the setter for paid leads, and does David book his own free surveys from Meta, or should the office do all booking?
2. Paid surveys: after Terry or Graham write the report, who closes the remedial works, them, David, or the office?
3. Follow-up cadence: is day 2 / day 5 / team at day 7 / lost at day 21 right, or do you want different numbers?
4. Below-lowest pricing: Lewis only, or Max as well? Should it be a button in the quote?
5. Commission: do surveyors get paid on won value, and when, on deposit or on balance paid?
6. Lost reasons: are the five above enough?
7. Calendars: one GHL calendar per surveyor, or shared calendars with the office assigning?
8. How many surveyors by when? That sets how soon the "My quotes to chase" and Insights views matter.

## Max's answers (29 Dec 2026) and what they change

- **Free vs paid.** Free surveys exist to sell remedial works. Paid surveys deliver a full report and sometimes no works are needed, but the main objective is still the works. So both pipelines share the same Close stage, and a paid report that recommends works counts as Quoted. A paid report with no works needed closes as **No works** (not Lost), so it does not drag conversion down.
- **Who closes.** The surveyor who did the survey owns the close, free or paid (both earn 5% so the incentive sits with them). Team helps from the "help close" list.
- **Booking.** The office books every survey, including David's free ones. David turns up and surveys.
- **Follow-up.** Fixed day-based rules are wrong because customers often give a later date. Use a **next action date** on every open quote instead: the surveyor sets it after each touch ("call back 10 March"). Default suggestions (2 and 5 days) only when no date is set. Nothing is auto-lost. A quote with no date and no touch for 21 days shows as Stale on the team list. This lives as a board in the app, not as another GHL pipeline: GHL stays at Quoted until Won, Lost or No works.
- **Below-lowest pricing.** Lewis only. Ask-for-approval from the quote, recorded on the job.
- **Commission.** Paid on balance paid. David: £500 a week plus 5%. Terry (and Graham): £150 per paid survey plus 5% on remedial works won from their surveys.
- **Calendars.** Separate calendars for free and paid stay in GHL (the office books there, confirmations and reminders run there). The office assigns the surveyor in the app and the app writes the assignment back to GHL (card owner, and the appointment's assigned user). For four free surveyors the Free calendar becomes round robin over those users, with the office able to override in the app.
- **Team.** Today David (free), Terry and Graham (paid). Target four surveyors like David.

## Build order

1. **Quotes to close** board: per surveyor and team; columns Fresh, Chasing, Parked (future date), Help needed, Stale; next action date, touch log, outcomes Won / Lost (reason) / No works. Reasons mirrored to GHL as tags.
2. **Ask Lewis** on below-lowest pricing from the quote, with the answer recorded.
3. **Assignment → GHL**: assigning in the app updates the GHL appointment's user and the card owner. Round-robin free calendar set up in GHL when surveyors 2-4 arrive.
4. **Commission in Pay**: rules per surveyor (weekly rate, per paid survey, 5% on works balance paid), statements by month.
5. **Insights per surveyor**: surveyed → quoted → won, average order, days to close.
6. **Handover checklist** on the works job.

## Progress (29 Dec 2026, evening)

1. **Quotes to close** — live. Office: Property Care → Quotes to close (Fresh / Chasing / Parked / Help needed / Stale, filter by surveyor). Phone: new Quotes tab. Log a touch, park to a date, Won (order form), Lost with reason or No works. Outcomes and reasons mirror to GHL as stage + tags (`lost:price`, `no-works`…). Quote responses from the phone set the same outcome.
2. **Discount with Lewis's say-so** — live (migration 036 run). Phone quote → Discount: down to the sheet's lowest without asking, below that "Ask Lewis"; the quote cannot be sent while pending or declined. Lewis approves or declines from Quotes to close (and gets a notification). Surveyors now see the lowest prices on their Prices tab, as on the paper sheet.
3. **Assignment → GHL** — live. Assigning a surveyor in the office updates the GHL card owner and the appointment's assigned user. The reconciler takes the surveyor GHL put on a booking (round robin ready).
4. **Commission in Pay** — live . Pay → Surveyors: weekly rate + per paid survey + % commission, each editable per surveyor; commission counts when the balance is paid, on the works value ex VAT after discounts; statements as before.
5. **Insights per surveyor** — live on the Property Care Overview: surveyed, quoted, won/lost, win rate, average order, won value, days to close, open quotes; this month / 90 days / this year.
6. **Handover checklist** — live on every works job that came from a survey : access, parking, materials, customer expectations, scope read, deposit, guarantee.


## Customer, calendar and messaging build (29 Dec 2026, night)

- **Customer page** at Customers → click a name: contact, Customer/Prospect, FREE and PAID badges, properties, surveys, quotes, remedial works, money (fees, deposits, balances), guarantees, every message and follow-up, link to the GHL contact.
- **Job page** now says FREE SURVEY or PAID SURVEY in the header, with actions that fit: free = Survey sheet + Quote; paid = Survey & report + Quote + Request survey fee. Customer name links to the customer page.
- **Guarantees** live under Remedial works → Guarantees (moved from Paid surveys), on every works job as a Guarantee card (issued certificate or "not issued yet, issued from the survey job once complete and paid"), and on the customer page. Issuing stays on the survey job (GuaranteePanel) with its gates.
- **Works → GHL**: new GHL calendar "Property Care Works" (id 84xwP55NrCYRGIHy4TDv) set as the division's booked calendar; Lewis is the default appointment user. Booking a start date in the app creates the GHL appointment; moving it moves the appointment. 14 existing works jobs were given their GHL contact ids.
- **Works booking confirmation**: the first start date sends the standard HUBB booking confirmation (deposit link only if the deposit is still owed); a later move sends a short new-date note. Falls back to WhatsApp if there is no email and the window is open; otherwise the office is told to phone.
- **Day-before works reminder**: emailed by the daily digest run for works starting tomorrow (no GHL workflow needed, so nothing to maintain there).
- **Balance paid** (Stripe or marked paid in the office): thank-you + Google review request emailed (set `REVIEW_URL` in Vercel for the link; without it the email asks without a link), "Issue guarantee certificate" added to To do due in 3 days, office notified.
