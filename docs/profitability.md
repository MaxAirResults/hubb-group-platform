# Where the money is: sales and operations deep dive (31 Dec 2026)

Live numbers from the app and both GHL accounts today. Ranked by pounds, biggest first. Each item says what is leaking,
what is already built to catch it, and what is still needed (process or build).

## Property Care

### 1. £136,000 of open quotes nobody has followed up
40 quotes are open. Median age 66 days. 19 are past their valid-until date (£133k). Not one follow-up has ever been logged.
This is the single biggest pile of money in the business.
- Built: Quotes to close (Fresh / Chasing / Parked / Help needed / Stale), touch log, next-action dates, Lewis's discount approval, Won → order form.
- Needed, process: a quote-revival week starting 5 Jan. Every open quote gets a call, a logged outcome and a next date. Surveyor first, office from day 7.
- Needed, build (small): **Reissue quote** for expired ones: same lines re-priced at today's sheet, new validity, old quote marked superseded. A price rise since the original is a reason to call, not an excuse to leave it.
- Target: even 25% of the open book is £34k of works.

### 2. 31 surveys done and never quoted
21 free (David's visits that ended on paper or in conversation) and 10 paid (report written, works never priced).
Every one is a customer who let us into their house and heard nothing with a number on it.
- Built: the quote generator on the phone, the paid report → quote path, the "No works needed" outcome so genuine no-works cases drop out cleanly.
- Needed, build (small): a **Surveyed, not quoted** column on Quotes to close, red after 48 hours. Rule: a survey ends in a quote or "No works" within two days, no exceptions.
- Needed, process: paid reports should carry the recommended works as a quote by default. The customer paid £399 to be told what is wrong; the next line is what it costs to fix.

### 3. Survey fees never requested: ~£4,800
12 paid surveys were carried out and the £399 fee was never asked for. Fee requested but unpaid: 0, so when it is asked for, it is paid.
- Built: fee request from the job, per-job amount, Stripe link, report released on payment.
- Needed, build (small): **fee link at booking**. When a paid survey lands from the GHL calendar, the fee request goes out automatically with the booking confirmation. Pay before the visit. Cuts no-shows too.
- Needed, now: office to send the 12 outstanding requests from each job page.

### 4. Insurance-backed guarantee sold on 28% of quotes
7 of 25 sent quotes carry the IBG line at £546. The paper sheet lists it under "Add to the order".
- Needed, build (small): IBG **on by default** in the quote generator for works over £2,000, with a tap to remove and a reason. Presented as part of the job, not an extra.
- Worth: on last quarter's volume alone, 18 more quotes × £546 = ~£9,800 a year of pure margin at current flow, more as volume grows.

### 5. Deposits and balances
11 of 17 won jobs have no deposit recorded. Two completed jobs have unpaid balances, about £3,900.
- Built: the order form takes the deposit on the doorstep (card, transfer, cash) or raises the Stripe link; Xero deposit and balance invoices; balance paid releases the thank-you and the guarantee task.
- Needed, process: office records the 11 legacy deposits (they were taken, the app does not know) and chases the two balances this week. From Monday the order form makes this automatic.

### 6. Free survey funnel: 31 leads never booked, 1 won
71 free-survey cards since November: 31 never got past New lead / Chasing (44%), 40 were booked or beyond, 1 won in the app so far (December's quotes were on paper).
- Built: GHL chasing stages, no-show handling, the app's follow-up board.
- Needed, process: speed to lead. A Meta lead rung inside five minutes books at two to three times the rate of one rung the next day. Who owns the phone between 8 and 8?
- Needed, build (GHL): a no-answer text sequence on Chasing 1–3 with the booking link, so leads book themselves.
- Measure from Monday: David's surveyed → quoted → won numbers are on the Overview. Four Davids only pay if this ratio is right.

### 7. Lost reasons: none recorded until this week
We cannot say why we lose. From now every Lost needs a reason; after a month the pattern tells us whether to fix price, speed or the offer.

## Leak Detection

### 8. 130 of 231 leads lost since November
GHL leak pipeline since 1 Nov: 67 won, 130 lost, 20 new, 8 booked. A 56% loss rate on inbound leak enquiries is the biggest leak on this side.
Some are genuinely not ours (wrong area, not a leak). Many will be unanswered calls or no call-back.
- Needed, process: answer rate and call-back time measured in GHL; a missed-call text ("Sorry we missed you, book here") on every missed inbound.
- Needed, GHL: a lost-reason field on Job Lost, so we know.
- Worth: at £1,700 average invoice, every 10 extra bookings a month is £17,000.

### 9. £26,000 of leak invoices unpaid, 3 over 30 days
12 raised invoices unpaid. Most customers pay on the day (median 0 days), 10 took over a week.
- Built: GHL Invoicing sends the invoice and the minute-by-minute sync marks it paid; Invoices page shows unpaid and overdue.
- Needed, GHL config: automatic payment reminders on GHL invoices at 3, 7 and 14 days.
- Needed, process: the three over 30 days get a call today.

### 10. Follow-on works after a leak: 2 cards sitting in GHL
The leak report already captures "remedial works required" and drying needs. Those are Property Care jobs.
- Needed, build (small): when a leak report says remedial works are required, create a **free survey lead** for Property Care and a To do for the office. Every leak that leaves damage behind becomes a damp or repair enquiry we already own.

### 11. Charging for what we use
41% of leak visits used tracer gas; out-of-hours is 10% of hours. Both are billable lines. Materials: 27 rows, markup applied by the division setting.
- Needed, build (small): a check on the job sheet, if the report says tracer gas was used, the invoice must carry a gas line (warn before submit). Same for out-of-hours when the clock shows it.
- Needed, check: confirm the materials markup setting is where you want it.

### 12. Engineer pay: £35,000 held
55 held pay lines, mostly December's import awaiting the office's who-did-what review. Not a revenue leak, but unreleased pay costs goodwill, and wrong splits cost money. The review list is docs/leak-import-december-review.md.

## Both sides

### 13. Reviews
Built and parked: the thank-you with a Google review link after the balance is paid. Reviews are the cheapest lead source there is. Add the link when ready (REVIEW_URL).

### 14. Re-marketing the lost
123 dead paid-survey leads parked as Lost with a `lost` tag, 130 leak losses, 31 unbooked free leads. All tagged in GHL. A quarterly "still got the damp?" email and text to those lists costs nothing.

## Build list that comes out of this, in order

| # | Build | Size | Catches |
|---|---|---|---|
| A | Surveyed-not-quoted column on Quotes to close | small | item 2 |
| B | IBG on by default over £2,000 | small | item 4 |
| C | Reissue expired quote at today's prices | small | item 1 |
| D | Fee link at booking for paid surveys | small | item 3 |
| E | Leak report → Property Care free-survey lead | small | item 10 |
| F | Tracer gas / out-of-hours billing check on the job sheet | small | item 11 |
| G | GHL: missed-call text, no-answer sequence, invoice reminders, lost-reason field | config | items 6, 8, 9 |

Process, not code: the quote-revival week, the 12 fee requests, the 11 deposits, the 2 balances, the 3 old invoices, the December pay review.


## Max's decisions (31 Dec)
- Keep the whole list; Max works through items 1, 3, 5, 7 himself with the detail, because some customers paid different amounts or by other routes and the app has not been updated yet. Do not bulk-fix data.
- Insurance-backed guarantee stays a line the surveyor adds in the quote builder, not on by default. Build B dropped.
- Deposits (item 5): ignore in the app for now, many were taken another way.
- Build E done: a leak report that says remedial works or drying are required creates a To do for the office ("Follow-on works to arrange"), notifies office and owner, tags the GHL contact follow-on-works.
- Quote revival week from 5 Jan is manual, using Quotes to close.
- Max, 31 Dec: leave A, C and D for now. F built: the leak job sheet checks tracer gas (report says used, no gas line) and out-of-hours (left after 5pm, no rate-2 line) before submit; the engineer adds the line with one tap or submits without, which writes 'Engineer confirmed no … charge' into the invoice notes so responsibility is theirs. G (GHL config) still open.
