# DOrSU StayFinder — Feature Inventory (Phase 0)

Produced by the unattended full inspection (see `docs/inspection-report.md`).
Status key: **Fully implemented** / **Partially implemented** / **Implemented but potentially broken** / **Duplicated** / **Obsolete** / **Unverified**.
"Live DB" notes come from the December 2026 remediation audit recorded in `supabase/README.md` (anonymous probes); nothing was queried against the live database during this inspection.

## Authoritative implementation per area (and why)

| Area | Authoritative implementation | Why this one |
|---|---|---|
| Authentication | Supabase Auth + `src/contexts/AuthContext.jsx` + `handle_new_user()` trigger (`supabase/functions.sql`) | Only signup path; trigger forces `renter`, metadata cannot set role. |
| Roles & permissions | `profiles.role` + column-level UPDATE grants + RLS helpers (`is_admin()`, `current_app_role()` in `supabase/policies.sql`), SECURITY DEFINER admin RPCs re-check server-side | Server is the only enforcement that survives direct API calls; `ProtectedRoute.jsx` is UX gating only. |
| Owner application & verification | `submit_owner_application` / `review_owner_application` RPCs (`supabase/owner_application_migration.sql`); admin UI `src/pages/OwnerApplications.jsx` at `/admin/owner-applications` | Sole path that grants the `owner` role; private documents bucket. |
| Property publication & management | `src/pages/Workspace.jsx` (Your Listings / Manage Your Properties), `boarding_houses.listing_status` | All owner CRUD + map pin + facilities toggles live here. |
| Room management | Workspace `ManageRooms` dialog + `src/components/RoomPhotoUploader.jsx`; `rooms` table | Includes room photos (#21, pending live). |
| Reservation creation | `request_reservation` RPC (`functions.sql`) via `src/lib/reservationRequest.js` | Server-validated; duplicate guard index is migration #20 (pending live). |
| Reservation transitions | `owner_decide_reservation` (`functions.sql`), `cancel_reservation` (#7, `renter_cancel_migration.sql`, pending live), `expire_unpaid_reservations` (`functions.sql`) | Direct client UPDATE on `reservations` is revoked; RPCs are the only writers. |
| Favorites | `favorites` table; toggle in Discover/Property; list in `AccountPages.Favorites` (Account tab `?tab=favorites`) | Legacy `/favorites` route now redirects to the Account tab. |
| Notifications | Producer triggers/RPCs in `notifications_center_migration.sql` (#12); client `src/lib/notificationsApi.js` + `NotificationBell.jsx` + `Notifications.jsx` | Server producers are the source of truth; client only reads/marks own rows. |
| Account management | `src/pages/Account.jsx` + `EditProfileDialog.jsx` + `AccountPages.jsx` (Favorites/Reservations) | Current social-profile page; older list-hub UI removed in commit `d3604b2`. |
| Admin moderation | `src/pages/Admin*.jsx` + `admin_dashboard_migration.sql` (#11) as corrected by `admin_security_hardening_migration.sql` (#13); `admin_logs` audit triggers | Hardening is the final definition in the documented run order 11 → 12 → 13. |
| Owner analytics | `src/lib/analytics.js` (pure, tested) + `src/pages/OwnerAnalytics.jsx` | All figures computed from fetched rows; no hardcoded stats. |
| Admin analytics | `src/lib/adminCharts.js` + `admin_daily_stats` RPC (#19, pending live; client fallback fetches rows) | RPC is authoritative when present. |
| Payments | PayMongo edge functions (`supabase/functions/create-paymongo-checkout`, `paymongo-webhook`) + `payment_migration.sql` (#6); pay button in `AccountPages.Reservations` | **Unverified live**: deployment/secrets not confirmed in this inspection. |
| Reviews | `reviews` table + `src/lib/propertyReviews.js` summary/sort + Property Reviews tab; eligibility policy (#9) | One rating per renter per house, confirmed/completed stay required. |
| Reports | Insert from Property page (`reports` table); moderation in `AdminReports.jsx`; owner sees reports on own listings in Workspace | Fully wired. |
| Maps & location | `src/lib/map.js` (pure helpers) + `InteractivePropertyMap.jsx` (Leaflet + clusters); CARTO tiles w/ OSM fallback | `VITE_CARTO_API_KEY` env; key was purged from git history — recreate locally. |
| Room photos | `src/lib/roomPhotos.js` + `imageProcessing.js` (validate/WebP ≤1600px) + `PhotoMosaic/PhotoViewer`; table from #21 (pending live, code tolerates absence) | Staged-until-save uploads; DB trigger caps 6/room. |
| Profile images & fields | `src/lib/profileImages.js` + `ImageCropDialog.jsx`; columns/bucket from #22 (pending live, code tolerates absence) | Client-side crop export (avatar 512², cover 1500×500). |
| Houses avatars/covers | `house-avatars` bucket (#14, status unverified live) + `boarding_houses.avatar_url`; page cover reuses `property-photos` `{house_id}/cover/…` | Fallback chain cover_url → gallery → branded. |
| Cross-tab session safety | `src/lib/sessionSync.js` (BroadcastChannel/storage) + `sessionGuard.js` (re-check before writes) | Prevents stale-session writes after sign-out in another tab. |
| Theme | `src/lib/theme.js` + `src/styles/tokens.css` (`data-theme` on `<html>`) + boot script in `index.html` | Single source of truth; persisted `stayfinder-theme`. |
| Error surfacing | `src/lib/errorMessage.js` friendly mapping; `ErrorBoundary.jsx` per-route; `Notice.jsx` | Maps Postgres codes (42703/42501/…) to user text. |

## Feature-by-feature inventory

| # | Feature | Purpose | Frontend | Backend / DB | Depends on | Status |
|---|---|---|---|---|---|---|
| F1 | Registration / login / password reset | Accounts for students, owners, admins | `Auth.jsx` (Auth + ResetPassword), `AuthContext` | Supabase Auth; `handle_new_user` trigger; email confirmation **disabled** by design | profiles table | Fully implemented |
| F2 | Role guards | Route protection by role | `ProtectedRoute.jsx` | RLS + column grants (server) | profiles.role | Fully implemented |
| F3 | Suspension enforcement | Suspended users blocked server-side | Route guard + `sessionGuard` | #16 `is_active_account()` folded into policies (status unverified live) | #11 admin RPCs | Implemented but potentially broken (live status unknown) |
| F4 | Discover / search / filters | Find boarding houses | `Discover.jsx`, `InteractivePropertyMap.jsx` | RLS public read of active listings; #15 grants (unverified live) | Map helpers, favorites | Fully implemented (depends on #15 live) |
| F5 | Property (BH) page | Social-style house page: header, tabs, room posts, reserve | `Property.jsx`, `ProfileHeader/Tabs`, `PhotoMosaic/Viewer` | boarding_houses, rooms, house_photos, room_photos (#21 pending), reviews, reports | Room photos, reviews, favorites | Fully implemented; photos/cover fields degrade pre-#21/#22 |
| F6 | Owner application | Renter applies to become owner with documents | `OwnerApplication.jsx` | #4 RPCs + private bucket | Admin review | Fully implemented |
| F7 | Admin owner-application queue | Approve/reject, grants owner role | `OwnerApplications.jsx` (admin) | `review_owner_application` RPC | Notifications producers | Fully implemented |
| F8 | Owner workspace (listings) | Create/edit/hide listings, facilities, map pin, photos | `Workspace.jsx` | boarding_houses, house_amenities, house_photos, `property-photos` bucket (#17) | Rooms, analytics | Fully implemented (photo bucket depends on #17 live) |
| F9 | Room management | Room inventory CRUD + availability | Workspace `ManageRooms` | rooms, tenant_occupancies | Reservations (occupancy) | Fully implemented |
| F10 | Room photos | Up to 6 photos per room, mosaic + lightbox | `RoomPhotoUploader`, `PhotoMosaic`, `PhotoViewer`, `roomPhotos.js`, `imageProcessing.js` | `room_photos` table + trigger (#21 pending live) | property-photos bucket | Partially implemented (blocked on #21 live) |
| F11 | Reservation request | Student requests a room | Property reserve panel, `reservationRequest.js`, `ReservationSuccessDialog` | `request_reservation` RPC; duplicate guard #20 pending | Availability calc | Implemented but potentially broken (duplicates possible until #20 live) |
| F12 | Renter cancel | Cancel own pending/approved request | `AccountPages.Reservations` | `cancel_reservation` RPC (#7, **not applied live** per audit) | — | Implemented but potentially broken (fails live until #7) |
| F13 | Owner approve/reject | Decide requests | `Workspace.OwnerReservations` | `owner_decide_reservation` RPC | Notifications | Fully implemented |
| F14 | Expiration of unpaid | Awaiting-payment requests expire | (background) | `expire_unpaid_reservations()` + scheduler | pg_cron/scheduler not configured in repo | Unverified (no schedule evidence in repo) |
| F15 | Payments (PayMongo) | Pay via GCash/Maya checkout | `AccountPages` pay button | Edge functions + payments table (#6) | Secrets + webhook config | Unverified (deployment not confirmed) |
| F16 | Favorites | Save/unsave houses | Discover/Property toggles, `AccountPages.Favorites` | favorites table + #8 grants | RLS | Fully implemented |
| F17 | Reviews / ratings | Rate a house after confirmed/completed stay | Property Reviews tab, `propertyReviews.js`, `rating.js` popup eligibility | reviews table + #9 policy | Reservations | Fully implemented |
| F18 | Reports | Report a listing | Property Report action | reports table; admin moderation `AdminReports.jsx` | Admin notifications | Fully implemented |
| F19 | Notifications center | Per-user event timeline | Bell + `Notifications.jsx`, `notificationsApi.js` | #12 producers, category trigger, `notify_self` RPC, retention cleanup | Category fix file duplicates subset of #12 | Fully implemented if #12 live (unverified); **Duplicated** definition path (see inspection report C-04) |
| F20 | Account page (social profile) | Profile header/tabs, highlights, settings | `Account.jsx`, `EditProfileDialog`, `ProfileHeader/Tabs`, `InfoCard` | profiles columns (#22 pending), `profile-images` bucket (#22) | Favorites/Reservations tabs | Fully implemented; fields degrade pre-#22 |
| F21 | Owner analytics | Occupancy, trends, per-property performance | `OwnerAnalytics.jsx`, `analytics.js` | Live row fetches | Rooms/reservations | Fully implemented |
| F22 | Admin console | Overview, listings, users, reservations, reports, settings, audit/activity logs | `AdminLayout` + `Admin*.jsx` (lazy) | #11/#13 RPCs, #19 stats RPC, admin_logs triggers | is_admin server checks | Fully implemented; charts degrade pre-#19 |
| F23 | Admin user suspend/role | Suspend/reactivate, role change (not self) | `AdminUsers.jsx` with confirm+reason dialog | `admin_set_user_status/role` RPCs (self-guards server-side) | #16 enforcement | Fully implemented. **No account-delete feature exists** (suspend-only). |
| F24 | Facilities catalogue admin | Manage amenity list | `AdminSettings.jsx` | amenities table admin-write policy (#11) | Workspace toggles | Fully implemented |
| F25 | Audit / activity logs | Who did what | `AdminAuditLog/ActivityLog.jsx` | admin_logs + audit triggers (#13) | — | Fully implemented (depends on #13 live) |
| F26 | House avatar | House profile picture | Workspace + BH page `ProfileHeader` | `house-avatars` bucket (#14 + owner-only fix file) | avatar_url column | Implemented but potentially broken (live status unverified; #14 reported unapplied in Dec 2026 audit) |
| F27 | Map + distances | Pins, clusters, distance-to-DOrSU, directions links | Discover/Property/Workspace pickers | lat/lng columns (#5; type discrepancy numeric vs double — see report) | CARTO key env | Fully implemented; campus coordinates unverified |
| F28 | Theme (light/dark) | Orange palette, both modes | `ThemeToggle`, `theme.js`, `tokens.css` | — | localStorage | Fully implemented |
| F29 | Toasts / dialogs | Confirmations, success feedback | `ConfirmDialog`, `AdminToasts`, reservation success dialog (renderer in `Layout.jsx`) | notifications for persistence | — | Fully implemented |
| F30 | Legacy data migration | Import old PHP/MySQL data | — | `scripts/legacy-migration/README.md` + `docs/DATA_MIGRATION_PLAN.md` | CSV exports (none in repo) | Partially implemented (documented only; no dump present) |

## Duplicated / legacy surfaces found

- **`docs/FEATURE_INVENTORY.md`** — older inventory; several rows now wrong (notifications "future work", review UI "future work"). Kept for history; this file supersedes it. Listed in decisions-needed.
- **Root `schema.sql`** (pg_dump, 18 tables) vs **`supabase/schema.sql`** (hand-written subset, 15 tables, no RLS enables). Documented as authoritative-copy vs reference in `supabase/README.md`. **Duplicated** by design; risk is a fresh-project run of the subset.
- **`supabase/notifications_category_fix_migration.sql`** — subset duplicate of #12 statements (selective remediation if #12 was partially applied). Order-dependent; see migration map.
- **`house_avatars_owner_only_migration.sql`** — follow-up that replaces #14 bucket policies; **not numbered in `supabase/README.md`** (documentation gap).
- **CSS** — `src/styles.css` (2,277 lines, minified first line + appended profile sections) contains repeated selectors across desktop/mobile blocks; 21 `!important` uses. No conflicting duplicate was proven harmful in this pass; catalogued in the inspection report.
- **Naming overlaps** (documented, not renamed): "Reservations" (owner nav) vs "Reservation requests" (heading) vs "My Reservations" (student); DB `amenities`/`house_amenities` vs UI label "Property Facilities".
