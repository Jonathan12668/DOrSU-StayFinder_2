# DOrSU StayFinder — Role-Based User Acceptance Test Report

- **Date:** 2026-12-15
- **App:** React + Vite + Supabase (dev server `http://localhost:5173`, commit `65a5da9`)
- **Method:** Real browser execution in an isolated incognito tab. Dedicated test account:
  `stayfinder.qa.student@example.com` (role `renter`, created by QA, still active).
  The account owner's personal session (default tab) was never mutated.
- **Status:** Testing complete. **No fixes have been applied** — awaiting your review.

## Summary counts

| Result | Cases |
|---|---|
| ✅ PASS | 49 |
| ❌ FAIL | 6 |
| ⛔ BLOCKED | 5 groups (see below) |
| ❓ NOT VERIFIED | 4 |
| **Executed** | **59** |

Headline: **all 17 student-side security probes were correctly DENIED by the database**
(role escalation, self-suspension, house creation, every admin RPC, cross-user profile
reads, fake-target reports/reviews/favorites, storage uploads). The owner-application
flow works end-to-end and does **not** auto-approve. Remaining failures are one partial
live migration, one tablet-layout defect, one env-dependent unit test, and minor leaks.

## Defects found

| ID | Severity | Defect |
|---|---|---|
| QA-02 | **Medium** | Live `notifications.category` column missing (`42703`). Every page load fires failing notification queries (400s in console). The app's fallback query keeps the Notifications page working, but the live DB is in a partially-migrated state. **Fix:** apply the notifications-center migration / add the column in the Supabase SQL editor. |
| QA-04 | **Medium** | Horizontal overflow on the home page at tablet widths: at 768px the header content extends to ~1125px (scrollWidth 1125); same at 1024px (1138px). Phones (360/390/417px) and desktop (1440px) are fine. Tablet users must side-scroll; the desktop header (logo, nav, search, Filters, account) does not collapse until phone widths. Evidence: `qa-evidence/tablet-768-home-overflow.png`. |
| QA-01 | Low | `npm test` fails 1/65: `map.test.js` "returns URL unchanged when no key configured" — when `VITE_CARTO_API_KEY` is present in `.env.local`, `withCartoKey(url, undefined)` picks up the env key and the assertion fails. Test-environment coupling only; app behavior is correct. |
| QA-03 | Low | `house-avatars` storage bucket: **any** authenticated user (incl. renter) can upload/delete files under their own-uid folder, although the bucket is intended for approved owners' house avatars. Impact limited to storage-quota abuse in one's own folder; probe file was deleted after the test. `property-photos` correctly denies non-owners. |
| QA-05 | Low | Visiting `/property/<nonexistent-id>` renders the raw PostgREST text *"Cannot coerce the result to a single JSON object"* instead of a friendly not-found message (page itself does not crash; "Back to listings" works). |

Informational (not counted as defects):

- **OBS-1:** Password-reset request for the QA account was rejected by Supabase
  ("Email address … is invalid") because GoTrue refuses the reserved `example.com`
  domain. The app-side flow (generic anti-enumeration message on success) is correct in
  code; actual email delivery remains **NOT VERIFIED** (no real mailbox used).
- **OBS-2:** Login throttling: 3 wrong-password attempts all returned
  `400 Invalid login credentials` with no lockout/rate-limit response. Throttling beyond
  3 attempts is **NOT VERIFIED** — check the project's Auth rate-limit settings in the
  Supabase dashboard if you want it enforced earlier.
- Live DB state observed: migrations for account-status enforcement, property-photos
  storage, and `admin_daily_stats` **are applied** (`is_active_account()` exists and
  returns correctly; both storage buckets exist; `admin_daily_stats` exists and is
  admin-gated) — but `boarding_houses` and `amenities` contain **0 rows**, and the
  notifications `category` column is missing (QA-02).

## Results by phase

### Phase 1 — Startup, auth, discovery (partially executed earlier, re-verified where noted)
- `npm run lint` — 0 errors ✅ · `npm run build` — passes ✅ · `npm audit --omit=dev` — 0 vulnerabilities ✅
- `npm test` — **64/65 pass** ❌ (QA-01 only)
- CARTO basemap tiles load live in the browser (key picked up from env) ✅; layer switch Standard↔Satellite works (18 tiles) ✅
- Map zoom buttons / drag / fit-pin gestures — ❓ NOT VERIFIED (automation clicks on Leaflet controls were ineffective; code path is identical to the verified layer switch — needs a manual check)
- Registration → immediate session, role forced to `renter`, no email confirmation ✅
- Session persists across refresh ✅ · Invalid login shows "Invalid login credentials" ✅ · Valid login ✅
- Header search updates URL (`?q=dahican`) — URL-as-truth ✅

### Phase 2 — Student (renter) experience
- Route guards: renter is blocked from `/owner/workspace` and `/admin/users` with a clear wrong-account-type message ✅
- Account dashboard renders identity, setup sections, and live counts (0 saved / 0 reservations) ✅
- Profile edit (name) saves and persists in DB ✅ (test value reverted afterward)
- Favorites and My Reservations render correct empty states ✅
- Notifications page renders (via fallback query) — functionally ✅, defect QA-02 ❌
- Logout requires confirmation dialog, then clears session and redirects to `/login?next=%2Faccount` ✅

### Phase 2b — Student security probes (direct API, as renter)
All correctly denied ✅: self role→admin (`42501`), self-suspend (`42501`), insert
boarding house (`42501`), `admin_set_user_status` / `admin_set_user_role` /
`admin_manage_listing` (`P0001` "Only administrators…"), `admin_daily_stats` (`42501`),
`is_admin() = false`, profiles list returns only own row, other-profile read = 0 rows,
fake-house favorite (`23503` FK), fake-target report (`42501`), fake-reservation review
(`42501`), PNG upload to `property-photos` (`AccessDenied`), text upload rejected by
bucket MIME config. **Exception:** `house-avatars` own-folder upload succeeded — QA-03 ❌

### Phase 3 — Owner application
- Form renders with profile prefill (name/email), relationship select, 3 document
  upload slots (ID, ownership proof, property photos; PDF/JPG/PNG, max 10 MB) ✅
- Submitted with clearly-labeled QA test records ✅
- Result screen: "APPLICATION RECEIVED — Status: Under Review", explicitly **not**
  auto-approved ✅
- DB verification: application `status = pending`, 3 documents recorded
  (`identity_document`, `ownership_proof`, `property_photo`), account role still
  `renter` ✅
- Owner Workspace CRUD/analytics — ⛔ BLOCKED (application is pending; no approved
  owner fixture exists)

### Phase 4 — Administrator
- ⛔ BLOCKED (UI): no admin test credentials exist, so Admin Dashboard analytics,
  user management (suspend/restore/role changes), owner-application approvals,
  listing moderation, reports queue, and audit/activity logs could not be exercised
  through the UI.
- ✅ Server-side equivalents verified from the student side: every admin RPC denies
  non-admins (see Phase 2b), and `admin_daily_stats` is gated (`42501`) for both
  student and anonymous callers.
- ❓ Admin self-suspend/self-demote protection and suspended-user enforcement —
  NOT VERIFIED end-to-end (needs an admin session to suspend the QA account;
  `is_active_account()` confirmed present and returning `true` for an active user).

### Phase 5 — Logged-out visitor
- `/account`, `/admin/users`, `/owner/workspace` all redirect to `/login?next=…` ✅
- Anonymous API: `admin_daily_stats` denied (`42501`) ✅, profiles denied (`42501`) ✅,
  boarding houses readable (0 rows) ✅
- `/reset-password` without a recovery session shows a graceful invalid/expired-link
  message, no crash ✅
- Unknown route renders "Page not found" ✅
- Fake property ID → QA-05 ❌ · Reset-email delivery → ❓ NOT VERIFIED (OBS-1)

### Phase 6 — Responsive (measured via same-origin iframe viewports)
- Home @ 360 / 390 / 417 / 1440 — no horizontal overflow ✅
- Home @ 768 / 1024 — **overflow** ❌ (QA-04; evidence screenshot saved)
- Login, Account, Owner Application, Favorites, My Reservations, Notifications @ 390
  — no overflow ✅
- Mobile menu @ 390 opens (aria-expanded, correct links) ✅
  (`qa-evidence/mobile-390-home-menu-open.png`)
- Secondary pages @ tablet widths — ❓ NOT VERIFIED

## ⛔ BLOCKED groups (need your input/fixtures)

1. **Listing-dependent student flows** — live DB has 0 boarding houses and 0 amenities:
   property details with real data, favorite add/remove, review submission UI,
   report-from-property UI, reservation request/cancel cannot be exercised.
2. **Owner Workspace** — needs an approved owner. Your admin can approve the pending
   QA application ("QA TEST Boarding House (test record)") to create one.
3. **Admin UI (whole phase)** — needs an admin test account. Create one by registering
   a test user, then promoting **from the Supabase SQL editor only**, e.g.
   `update public.profiles set role = 'admin' where id = '<test-user-uuid>';`
   (never promote through the app's own UI/API — that path is intentionally locked).
4. **Suspended-account enforcement E2E** — needs admin to suspend the QA student account.
5. **Admin self-protection E2E** — needs the admin session from (3).

## Test-data cleanup status

- QA student account (`stayfinder.qa.student@example.com`) remains active as a renter —
  recommended: after your review, delete it and reject its pending owner application
  ("QA TEST Boarding House (test record)" — clearly labeled, no real property).
- All denied probes created **no rows**. The one successful storage probe
  (`house-avatars`) was deleted immediately. Profile edits were reverted.
- Screenshots: `qa-evidence/mobile-390-home-menu-open.png`,
  `qa-evidence/tablet-768-home-overflow.png`.

## Suggested fix order (after your review — nothing changed yet)

1. QA-02: apply the missing `notifications.category` migration on the live DB (SQL editor).
2. QA-04: make the header collapse (hamburger / hide search) at ≤1024px, or allow wrap.
3. QA-01: stub/override the env key in `map.test.js` so the suite is env-independent.
4. QA-03: tighten `house-avatars` policies to approved owners only.
5. QA-05: map PGRST116 on Property page to a friendly "Property not found".
6. Seed 1–2 test listings + amenities, create owner/admin test fixtures, then re-run
   the blocked phases. Also remember `VITE_CARTO_API_KEY` in Vercel + redeploy.
