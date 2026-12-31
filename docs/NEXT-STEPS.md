# Next steps (written 29 Dec 2026, late; updated 31 Dec)

**Launch: everyone at once on Monday 4 January 2027.** No pilot. Install guide goes out the Friday before.

Where we are: platform live at https://hubb-group-platform.vercel.app (and app.hubbgroupltd.co.uk once DNS is in).
Security fixed, speed fixed, Leak Detection December history imported (pay held), GHL reshaped, customer page, price sheet,
quotes-to-close, discounts with Lewis's approval, pay rules, guarantees surfaced, works confirmations and reminders.
Full detail: docs/launch-readiness.md. Framework: docs/sales-process/framework.md.

## Max, in order

1. ~~DNS~~ done 31 Dec: app.hubbgroupltd.co.uk resolves publicly and serves the app with a certificate.
2. **Vercel env**: `STRIPE_WEBHOOK_SECRET` (Stripe → Developers → Webhooks → the hubb-group-platform endpoint → signing secret),
   `REVIEW_URL` (Google review link). `PUBLIC_APP_URL` set 31 Dec.
3. **Supabase**: Settings → Database → enable daily backups (PITR on Pro). Auth URLs done 31 Dec (site URL + both redirect patterns).
4. ~~Xero redirect URI~~ done 31 Dec (old survey-app URI replaced; vercel.app one kept).
5. **GHL**: edit workflow "New Workflow : 1791906425995" webhook action: header `x-agent-secret` = value in
   `docs/pc-import/cutover/.agent-cmd-secret`, remove `?secret=` from the URL. (Low priority.)
6. **Push to GitHub** whenever a terminal is open: `git push origin HEAD && git branch -f main combine-survey-app && git push origin main`.
7. ~~Pilot~~ Max decided everyone goes live together on 4 Jan 2027. Send docs/install-guide.md to all 13 on 2 Jan; 20-minute install session on the Monday morning; 9 people need a password reset first (Terry, Graham, Harvey, Freddie, Luke, Arron never signed in; Lewis, Francesca, Ali, Dean, Charlie last in November).
8. **Office**: work through docs/leak-import-december-review.md to confirm who did each flagged day, then release held pay.
9. **Decide** the date engineers stop invoicing in GHL and use the app job sheet; name surveyors 2-4 for the free survey round robin.
10. **Data input**: anything still on paper or in GHL only (customer details, open quotes not in the app) goes in through the app:
    Customers → Add a survey / Add remedial works; Price list is loaded; leak history Nov+Dec is in.

## Claude, once DNS resolves
- Verify app.hubbgroupltd.co.uk, test sign-in, set PUBLIC_APP_URL if Max has not, re-check CSP on the new host.
- Test booking on the "Property Care Works" GHL calendar from a works job (appointment appears, confirmation email sent).
- Set up round-robin on the Free Home Survey calendar when surveyors 2-4 exist; create their app logins (Team → Add) and GHL users.
- Error alerting (Sentry free tier) if Max wants it.
- Then: optimistic updates in the office app; trim the shared first chunk; Drainage division when it starts (GHL config fields).

## Open decisions for Max
- Error monitoring: Sentry or rely on Vercel logs + digest?
- Should "No works needed" paid reports count for Terry/Graham's commission? (Currently no commission: nothing won.)
- Insurance-backed guarantee product: who issues (provider), when, and the £546 price on the sheet stays?

## Leak Detection history scope (31 Dec)
Max: only November and December 2026 belong in the app (both imported). January to October stays in GHL. Do not import it.
