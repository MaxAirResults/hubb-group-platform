# Next steps (written 29 Dec 2026, late)

Where we are: platform live at https://hubb-group-platform.vercel.app (and app.hubbgroupltd.co.uk once DNS is in).
Security fixed, speed fixed, Leak Detection December history imported (pay held), GHL reshaped, customer page, price sheet,
quotes-to-close, discounts with Lewis's approval, pay rules, guarantees surfaced, works confirmations and reminders.
Full detail: docs/launch-readiness.md. Framework: docs/sales-process/framework.md.

## Max, in order

1. **DNS** at the registrar (LiveDNS nameservers): CNAME `app` → `cname.vercel-dns.com`.
2. **Vercel env**: `STRIPE_WEBHOOK_SECRET` (Stripe → Developers → Webhooks → the hubb-group-platform endpoint → signing secret),
   `REVIEW_URL` (Google review link), and after DNS `PUBLIC_APP_URL=https://app.hubbgroupltd.co.uk`.
3. **Supabase**: Settings → Database → enable daily backups (PITR on Pro). After DNS: Authentication → URL configuration →
   add `https://app.hubbgroupltd.co.uk` to redirect URLs and set it as the site URL.
4. **Xero developer app**: add redirect URI `https://app.hubbgroupltd.co.uk/api/pc/xero-callback`.
5. **GHL**: edit workflow "New Workflow : 1791906425995" webhook action: header `x-agent-secret` = value in
   `docs/pc-import/cutover/.agent-cmd-secret`, remove `?secret=` from the URL. (Low priority.)
6. **Push to GitHub** whenever a terminal is open: `git push origin HEAD && git branch -f main combine-survey-app && git push origin main`.
7. **Pick the pilot three**: one office admin, one surveyor, one engineer. Install from docs/install-guide.md.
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
