# Phase 1 — Multi-division foundation

Status: awaiting Max's confirmation (2026-10-20)
Plan doc: https://claude.ai/code/artifact/b0dc5bb1-1181-42ba-a67e-b6058e88c731
Reuse source (LIVE — read only, never modify): ~/hubb-survey-platform

Goal of Phase 1: the skeleton only — divisions, auth + membership, RLS, the
per-division integration store, the division switcher. No business features.
Phase 1 is "done" when the RLS verification script passes (step 7).

## Step 1 — Scaffold the project

- Vite 8 + React 19 + Tailwind 4 (@tailwindcss/vite) + react-router 7, oxlint,
  `/api` Vercel serverless functions, `vercel.json`. Pinned to the SAME versions
  as hubb-survey-platform so ported code drops in without edits.
- `git init` (the current app is not a git repo; this one is from day one).
- Its OWN new Supabase project — new DB, new URL/anon/service-role keys.
  Nothing is shared with the live Property Care app.
- Brand theme in `src/index.css` as today, plus a per-division accent token.

## Step 2 — Migration 001: divisions + membership

- `divisions` — id, slug, name, legal_entity, accent colour, vat_rate, active,
  settings jsonb. Seeded with `leak_detection` (HUBB Group Maintenance Ltd) and
  `property_care` (HUBB Group Property Care Ltd).
- `profiles` — id -> auth.users, full_name, email, phone, is_group_owner,
  active, last_division_id.
- `division_members` — (division_id, profile_id, role), PK on both.
  role in ('admin','manager','surveyor','engineer').
- SECURITY DEFINER helpers (the hubb-survey-platform pattern, avoids RLS
  recursion): `is_group_owner()`, `my_division_ids()`, `in_division(uuid)`,
  `division_role(uuid)`, `is_division_staff(uuid)`.
- RLS on all three tables.

## Step 3 — Migration 002: the division-scoped pattern, proven

- `jobs` — the shared-core job table, `division_id uuid not null references
  divisions(id)`. Built now so the pattern is proven end to end before Phase 2
  ports anything onto it.
- A standard policy template applied per table: select/insert/update/delete
  gated on `in_division(division_id)`, narrowed to assigned-to-me for field
  roles, with `is_group_owner()` as the override.
- `scripts/check-division-scoped.mjs` — fails if any business table is missing
  `division_id` or has RLS disabled. Run on every migration from here on.
- Storage: bucket `hubb-files`, object paths `<division_slug>/<job_id>/...`,
  guarded by `storage_division_allowed(name)` (the storage_job_allowed pattern,
  division-aware).

## Step 4 — Migration 003: per-division integration store

- `division_integrations` — (division_id, provider) PK, access_token,
  refresh_token, expires_at, external_id, external_name, config jsonb,
  connected_by, connected_at, updated_at.
  RLS ON with NO policies: service role only, exactly as `app_integrations`
  works today, but keyed per division instead of per provider.
  providers: 'xero' | 'ghl' | 'stripe' | 'whatsapp'.
- `division_integration_status` — a view exposing ONLY provider, connected,
  external_name, expires_at, updated_at to staff, so the UI can show
  connected/expired dots with no secret ever reaching the browser.
- `api/_lib/divisionIntegrations.js` — `getIntegration(divisionId, provider)`
  and `saveTokens(divisionId, provider, ...)`.
- Xero OAuth *app* credentials (client id/secret/redirect) stay in env: one
  Xero app connects to many orgs, and the per-division part is the tenant id +
  rotating tokens. GHL PIT tokens and Stripe secret keys move OUT of env into
  this table, one row per division.
- Hard rule: every Xero / GHL / Stripe call takes `divisionId` as its first
  argument. No ambient default, so a leak invoice cannot be raised against
  Property Care's Xero org.

## Step 5 — Auth, profiles and division context in the app

- Port `AuthContext` from the current app.
- New `DivisionContext`: loads the signed-in user's divisions and their role in
  each; exposes `{ divisions, division, setDivision, role, isGroupOwner }`.
- Active division persisted in localStorage and mirrored to
  `profiles.last_division_id`.
- `ProtectedRoute` becomes division-aware: `allow={[...]}` resolves against the
  role in the ACTIVE division, not a single global role.
- Port Login and ResetPassword unchanged.

## Step 6 — Division switcher

- Switcher in the office shell header. Group owner sees every division; others
  see only theirs, and it hides itself when they have one.
- Per-division accent colour so the active team is obvious at a glance.
- `useDivisionQuery` helper that injects `.eq('division_id', division.id)` —
  so a forgotten filter is a UI bug, never a data leak. RLS is the backstop.

## Step 7 — Verify, then stop

- Seed: one group owner, one leak engineer, one Property Care surveyor, two
  jobs (one per division).
- `scripts/verify-rls.mjs` — signs in as each user on the ANON key and asserts
  that cross-division reads return zero rows and cross-division writes are
  rejected.
- That script passing is the gate into Phase 2.

## Decisions needed before step 1

1. New Supabase project for this app (new URL + anon + service-role keys).
2. Roles: one role per user per division + an `is_group_owner` flag for
   all-division access. Is Lewis a group owner or Property Care only?
3. The switcher is a view filter; RLS membership is the security boundary.

## Known Phase 3 dependencies (not blocking Phase 1)

- Leak Detection GHL sub-account to wire in.
- Whether Leak Detection has its own Xero org and its own Stripe.
- Out-of-hours rate figure.
- The current customer leak report (shapes the leak form + report PDF).
