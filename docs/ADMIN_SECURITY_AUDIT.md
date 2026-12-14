# DOrSU StayFinder — Admin Dashboard Security & Functionality Audit

Date: 2026-12-15 · Scope: `/admin/*` pages, RPCs, RLS, triggers, auth, CSV, notifications.
Method: code inspection tracing every admin action to its Supabase call, schema
verification against `schema.sql`, and live unauthenticated REST authorization
probes against the configured project (anon key only — no credentials used,
no production data modified).

## 1. Executive summary

The authorization architecture is sound: route guards are backed by server-side
`is_admin()` RLS, column grants, and SECURITY DEFINER RPCs that re-check the
caller. **However, the audit found that several admin features were broken at
runtime by wrong column names** (`boarding_houses.name`/`.city`,
`rooms.name`, `owner_applications.applicant_id` — none exist), which also would
have made notification triggers fail listing creation and listing reports.
These are fixed in code plus `supabase/admin_security_hardening_migration.sql`
(which must be run last). Suspended accounts also retained full app access;
app-side enforcement is now added, with a documented server-side residual.
No test-account credentials were available, so authenticated end-to-end admin
flows remain to be exercised by the project owner (steps in §8).

## 2. Files and database objects inspected

Pages: `AdminLayout`, `AdminOverview`, `AdminListings`, `AdminUsers`,
`AdminReservations`, `AdminReports`, `AdminSettings`, `AdminAuditLog`,
`AdminActivityLog`, `OwnerApplications`, `Notifications`, `NotificationBell`.
Core: `App.jsx`, `ProtectedRoute`, `AuthContext`, `Layout`,
`lib/adminCharts.js`, `lib/notifications*.js`.
DB: `schema.sql` (all tables/FKs), `policies.sql` (every policy + grants),
`functions.sql` (`is_admin`, reservation RPCs), `owner_application_migration.sql`
(`review_owner_application`), `admin_dashboard_migration.sql`,
`notifications_center_migration.sql`, `renter_cancel_migration.sql`,
`review_eligibility_migration.sql`, `profile_preferences_migration.sql`.

## 3. Findings

### CRITICAL-1 — Non-existent column names broke admin features and would have blocked writes
`boarding_houses` has `house_name` (no `name`, no `city`); `rooms` has
`room_name`; `owner_applications` has `user_id` (no `applicant_id`).
Verified live via REST: `select=name` → 400/42703, `select=city` → 400,
`house_name`/`room_name` → 200.
Impact before fix: Admin Listings page query failed; Admin Reservations join
failed; Overview unverified/recent-listing rows failed; Listings CSV export
failed; `admin_manage_listing` and `admin_notify_owner_decision` failed at
runtime; listing-create/report/favorite triggers raised errors that would
abort owner listing creation and tenant listing reports.
**Fixed:** all frontend selects/displays corrected; original migration files
corrected for fresh installs; `admin_security_hardening_migration.sql`
redefines the affected functions for databases that already applied them.

### HIGH-1 — Suspended accounts kept full access
Nothing checked `profiles.account_status`. A suspended user's JWT remained
valid in the app indefinitely (until token refresh at most reloaded profile).
**Fixed (app-side):** `AuthContext.refreshProfile` now signs suspended users
out immediately. **Residual:** a suspended user's JWT can still call
PostgREST directly until expiry; RLS policies do not check account status.
Recommended follow-up (not applied blindly): an `is_active_account()`
definer helper folded into write policies, tested with real accounts.

### HIGH-2 — `admin_notify_owner_decision` trusted the caller's claimed decision
Any admin could call it before/without a real decision, fabricating a
notification and a misleading audit row (it also used the wrong column,
CRITICAL-1). **Fixed:** hardening migration requires stored
`owner_applications.status = p_decision` (`FOR SHARE` read), else raises.

### MEDIUM-1 — Report status changes and amenity CRUD were not audit-logged
Direct PostgREST writes bypassed `admin_logs`. **Fixed:** audit triggers
(`audit_report_status_change`, `audit_amenity_change`) record admin-actor
changes server-side. Failed writes don't fire AFTER triggers, so failures
are not logged as successes.

### MEDIUM-2 — Invalid report transitions were offered in the UI
Resolved/dismissed reports could be sent back to "investigating".
**Fixed:** Investigate only from `open`; Resolve/Dismiss only from
`open`/`investigating` (resolved/dismissed are terminal in the UI).

### MEDIUM-3 — Trigger/helper functions kept default PUBLIC EXECUTE
Functions created without REVOKE are callable via PostgREST by anon/
authenticated (mitigated only by their `trigger` return type).
**Fixed:** hardening migration revokes EXECUTE from public/anon/authenticated
on all trigger helpers and `notify_all_admins`.

### MEDIUM-4 — Owner-application notification failure was silent
`decide()` only `console.warn`ed when the notify RPC failed, while telling
the admin "Application approved." **Fixed:** visible error toast + warning
in the success message naming the migrations to check.

### LOW-1 — Cancelled role change left the select showing the unconfirmed role
Controlled select wasn't reset when the confirm dialog was cancelled.
**Fixed:** handler reverts the control on cancel (confirm moved there).

### LOW-2 — Toast grammar (`verifyd`, `flagd`)
**Fixed** with a verb map in `AdminListings`.

### LOW-3 — Client-side paging over up to 1,000 fetched rows (admin tables)
Acceptable at current scale; move to server-side range pagination as data grows.

### LOW-4 — Notifications "load older" uses offsets
Deleting items between loads can skip/duplicate a row boundary. Minor.

### LOW-5 — `notify_self` accepts an arbitrary `related_id`
Only affects where the entry links; recipient is forced to the caller.

## 4. Verified PASSED

- **Route + server layers:** `/admin` logged-out → login with `next`
  (re-verified live); wrong-role users get the mismatch screen; every admin
  query is additionally gated by RLS, not just route hiding.
- **Anon REST probes (live):** `profiles`, `admin_logs`, `notifications`
  → 401/42501 permission denied; RPC `admin_set_user_role` as anon →
  not executable (404). Public `boarding_houses`/`rooms` reads work as designed.
- **`is_admin()`/`current_app_role()`:** SECURITY DEFINER, `search_path=public`,
  execute granted to authenticated (+anon for is_admin, standard), reads role
  from `profiles` — signup metadata cannot inject a role.
- **Privilege escalation:** column grants limit clients to
  `full_name, phone, preferences`; `role`/`account_status` change only via
  definer RPCs that re-check `is_admin()`, validate enums, and refuse
  self-suspension/self-role-change. `profiles admin insert` policy requires
  `id = auth.uid()` and `role='renter'` for self-signup rows.
- **RPC hygiene:** all admin RPCs use `security definer set search_path = public`,
  explicit revoke-from-public + grant-to-authenticated, input whitelists, and
  audit inserts in the same transaction (failed actions roll back, no false logs).
- **`review_owner_application`:** requires an *active* admin, blocks
  self-review, pending-only, rejection reason mandatory (≤2000 chars),
  applicant must be an active renter; writes the review record.
- **Owner/tenant isolation:** listing update/delete policies are
  `owner_id = auth.uid() OR is_admin()`; reservation reads are
  renter/owner-of-house/admin only; direct reservation/payment writes revoked
  (RPC-only); favorites are own-rows-or-admin.
- **Listing deletion integrity:** FK inspection — rooms/photos/favorites
  cascade; reservations keep history via `room_id ON DELETE SET NULL` plus
  name snapshots; reviews `SET NULL`; reports have no FK and are preserved.
- **Audit log integrity:** client insert/update/delete on `admin_logs`
  revoked (policies.sql + re-asserted in hardening); admin-read only.
  Every admin mutation path now logs: user status/role, listing lifecycle,
  owner decisions, report transitions, amenity CRUD.
- **CSV exports:** users/listings/reservations/activity export only profile
  and business fields — no password hashes, tokens, or auth secrets exist in
  `profiles`; downloads are generated client-side from RLS-visible rows.
- **Charts/stats:** all counts are `count:'exact'` queries; chart inputs are
  real `created_at` rows; bucketing is unit-tested (21/21 tests pass).
- **Reservations admin page:** read-only by design (no mutation calls —
  verified by grep); details modal shows snapshots.
- **Frontend states:** loading/empty/error, confirm dialogs, toasts, labeled
  controls, focus styles, mobile collapsing sidebar and scrollable tables
  are present on every admin page (code-inspected).

## 5. Issues fixed in this audit

Frontend: `AdminListings` (house_name select/display, city removal, toast
verbs), `AdminOverview` (house_name), `AdminReservations` (room_name join +
house_name fallback), `AdminSettings` (CSV house_name, city removal),
`AdminUsers` (select revert), `AdminReports` (transition guards),
`OwnerApplications` (visible notify failures), `AuthContext` (suspended
sign-out). SQL: column corrections in `admin_dashboard_migration.sql` +
`notifications_center_migration.sql`, and new
`admin_security_hardening_migration.sql` (decision validation, EXECUTE
revokes, audit triggers, privilege re-assertions, corrected
`admin_manage_listing` + listing triggers).

## 6. Requiring manual intervention

1. **Run `supabase/admin_security_hardening_migration.sql` LAST** in the
   Supabase SQL Editor (after all migrations 1–12). Live probe showed the
   admin RPCs are not present yet (404 as anon), i.e. migrations 11–12 may
   not have been applied — run the full ordered list in `supabase/README.md`,
   hardening last.
2. Exercise authenticated flows with test admin/student/owner accounts
   (never share passwords): suspend→sign-out behavior, role change,
   listing actions, owner decision notification, report audit rows.
3. Consider the `is_active_account()` RLS follow-up for HIGH-1 residual risk.

## 7. Tests performed

- `npm run build` — passes. `npm test` — 21/21 (analytics, rating, admin
  chart bucketing/CSV, notifications) — passes.
- Live anon REST authorization probes (results in §3/§4) — permission denied
  where expected; column-existence proof for CRITICAL-1.
- Preview smoke: `/admin` logged-out redirect, public home — pass.
- Static trace of every admin write to its RPC/policy/grant.

## 8. Tests that could not be performed

Authenticated role matrix (admin vs student vs owner) and suspended-session
behavior: no test-account credentials exist in this environment, and
passwords must never be shared. RPC/CSV/trigger execution against the live
DB: the admin functions are not installed there yet (see §6.1) and applying
migrations requires the project owner's SQL Editor access. Mobile viewport:
CSS inspected; a 390px check was done in an earlier session for public pages,
not re-run for admin pages this session.

## 9. Database migrations required

New: `admin_security_hardening_migration.sql` (no new tables/columns;
redefines 5 functions, adds 2 audit triggers, revokes EXECUTE/grants).
Corrected in place: `admin_dashboard_migration.sql`,
`notifications_center_migration.sql` (same column-name fixes, for fresh
installs). Run order: …11 admin_dashboard → 12 notifications_center →
13 admin_security_hardening.

## 10. Remaining risks & recommendations

1. HIGH-1 residual: enforce suspension in RLS (`is_active_account()`) or
   ban users via Supabase Auth admin API (sets `ban_duration`, invalidates
   refresh) when suspending — document runbook.
2. Add a CI RLS test suite using disposable test users (student/owner/admin)
   asserting cross-tenant denials; today's checks were manual/anon-only.
3. Server-side pagination for admin tables before data grows large.
4. Alert on audit gaps: nightly count of admin mutations vs `admin_logs`.
5. The PayMongo edge functions use the service role (bypasses RLS by
   design) — keep them signature-verified; out of scope for this audit.
