# Run-through before the guides go out (2 Jan 2027)

Four views, four logins. Your own login is the admin view. The other three are test accounts
(logins in `supabase/TEST-LOGINS.txt`, not in git). Every test job is for "TEST Customer" at
1 Test Street, with your own email as the customer's, so anything the app sends lands with you.
Sign out (Profile → Sign out) between roles, or use a private window per role.

Steps marked ⚠ create something outside the app (a GHL invoice, a Xero invoice, a Stripe link).
Do them if you want the full picture; tell me afterwards and I void them. Everything test gets
deleted once you are done.

## 1. Admin team view (your login)

1. Sign in at app.hubbgroupltd.co.uk. You land on the office Dashboard.
2. Bell top right: notifications open, nothing unread is fine.
3. Leak Detection → Board: find **LD-2027-0001** (TEST Customer, today 10:00, Test Leak Engineer). Open it: details, Time & costs, Push to GHL card.
4. Property Care → Free surveys: **SRV-2027-0001** booked 11:00 today, Test Surveyor. Paid surveys: **SRV-2027-0002** 13:30, fee shows paid.
5. Property Care → Remedial works: **PC-2027-0001** Works booked today, Test PC Crew, £2,850. Open it: scope, handover checklist, guarantee card.
6. Property Care → Quotes to close: 40 real quotes in buckets. Open one, do not touch it.
7. Customers: search "TEST". One customer, three jobs on the same page.
8. To do: empty of test items for now. Come back after step 2 below.
9. Team: the three test users are listed with their roles. Do not delete them yet.

## 2. Leak Detection engineer (Test Leak Engineer)

1. Sign in. You land on **Today**: LD-2027-0001 at 10:00. Tap it.
2. Address, what was reported, customer phone. Tap **On my way**, then **Start**.
3. **Report**: work through the steps. Take two photos from the camera. On Repairs and remediation put **"Plaster to kitchen ceiling needs replacing once dry"** in Remedial works required and Drying required: yes. Sign and submit.
   Check: close the app halfway through the report and reopen. It picks up where you left it (drafts).
4. **Job sheet**: Arrived 10:00, Left **17:45**. Do not add an out-of-hours line. Tap Submit.
   Check: the amber box stops you: time after 5pm with no out-of-hours line. Tap **Add the line**. Submit again. ⚠ This raises the invoice in GHL.
5. **Timesheets** tab: today's hours and pay line (held until the office releases it).
6. Profile: turn notifications on. The prompt appears once.
7. Switch to your admin login: To do has **"Follow-on works to arrange: Remedial works: Plaster to kitchen ceiling…"**, the bell has the same, and the leak job's activity says the report flagged follow-on works.

## 3. Surveyor (Test Surveyor)

1. Sign in. You land on the surveyor **Today** (light theme): two surveys, 11:00 free and 13:30 paid.
2. **Prices** tab: the sheet, search "rising", the covers-and-extras maths (11 m rising damp = £4,700.40).
3. Open the **11:00 free survey**. Tap **Start survey**. Fill the sheet: property, two rooms, readings, three photos, the sketch. Save.
   Check: airplane mode on, change a field, save, airplane mode off. It syncs without losing anything.
4. **Build quote**: add Chemical DPC 8 m and Replaster 9.6 m2. Add the insurance-backed guarantee from the list (it is not on by default). Total shows inc VAT.
5. **Discount**: open the discount sheet, ask for more than the headroom shows. It goes to Lewis for approval and the quote cannot be sent until he answers. Clear it.
6. **Send quote** ⚠ (email to your inbox, PDF attached). Read it as a customer would.
7. **Quotes** tab (Quotes to close): the quote is in Fresh. Log a touch: "Spoke to customer, calling back Monday". Set the next date.
8. Mark it **Won** → the order form. ⚠ Taking a deposit here raises the Xero deposit invoice and a Stripe link. Stop at the form if you would rather not.
9. Open the **13:30 paid survey**: the full survey form, then the report. Send the report ⚠ (email to you).
10. Calendar tab: availability. Profile: notifications on.

## 4. Property Care crew (Test PC Crew)

1. Sign in. You land on **Today**: PC-2027-0001 at 08:00, 2 days, £2,850. Tap it.
2. Where, what: address, the scope (DPC, replaster, waste), Day 1 plan.
3. **Survey pack** card: the survey's photos, sketch, cause and findings, and the handover notes. (Photos appear once step 3 of the surveyor run is done; before that the card says no survey yet.)
4. **Request** on the card: materials "2 x 5L DPC cream, 3 bags render" and a plan question. Check as admin: a To do and a notification arrive.
5. **Day sheet**: arrived, left, what was done, 40 %, two photos, materials used. Submit day 1.
6. Timesheets: the day is there. Profile: notifications on.
7. As admin: Remedial works shows PC-2027-0001 at 40 %, the crew's photos on the job, the request in To do.

## When you are done

Tell me which ⚠ steps you did. I void the GHL invoice, the Xero invoice and the Stripe link, then delete the three test users and every TEST job.
