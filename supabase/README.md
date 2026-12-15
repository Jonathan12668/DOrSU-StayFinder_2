# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

## StayFinder SQL files (apply in the Supabase SQL Editor)

Apply only the files whose objects are not already in your project, in this order:

1. `schema.sql` — exported production schema (types, tables, triggers). The authoritative copy is the pg_dump at the repo root (see "Schema files" below); this hand-written subset is kept for reference.
2. `policies.sql` — Row Level Security policies and client privileges/revokes.
3. `functions.sql` — `handle_new_user`, `request_reservation`, `owner_decide_reservation`, `expire_unpaid_reservations`.
4. `owner_application_migration.sql` — owner application tables, private documents bucket, `submit_owner_application` / `review_owner_application` RPCs.
5. `map_location_migration.sql` — latitude/longitude columns used by the map views.
6. `payment_migration.sql` — payment support for the PayMongo edge functions in `functions/`.
7. `renter_cancel_migration.sql` — `cancel_reservation(uuid)` SECURITY DEFINER RPC used by My Reservations (pending/approved only, own reservations only).
8. `favorites_privileges_migration.sql` — fixes `permission denied for table favorites` (42501): issues the missing table GRANTs that RLS policies alone don't provide. Safe to run even if only Favorites is broken.
9. `review_eligibility_migration.sql` — drops the old completed-only review policy; only renters with a confirmed/completed reservation at that boarding house may rate it (one rating per renter per house).
10. `profile_preferences_migration.sql` — adds `profiles.preferences` jsonb + column UPDATE grant so dashboard preference toggles persist. Run AFTER `policies.sql`.
11. `admin_dashboard_migration.sql` — SECURITY DEFINER RPCs `admin_set_user_status`, `admin_set_user_role`, `admin_manage_listing`, `admin_notify_owner_decision` (all re-check `is_admin()`, refuse self-suspension/self-role-change, and write `admin_logs`) plus the admins-only write policy on `amenities`. Required for the Admin Dashboard user/listing actions and CSV-independent audit trail.
12. `notifications_center_migration.sql` — adds `notifications.category` + `deleted_at`, timeline indexes, category-mapping trigger, event-producer triggers (reservation submitted/cancelled/confirmed/completed/expired, owner-application & listing admin alerts, listing reports, saved-listing updates), `notify_self` RPC, owner notifications inside `admin_manage_listing`, and `cleanup_old_notifications(90)` retention. Run AFTER `admin_dashboard_migration.sql`. **12a (selective alternative):** `notifications_category_fix_migration.sql` re-applies only the `category`/`deleted_at` subset of #12 — use ONLY if #12 was partially applied and notifications error with 42703; if #12 later runs in full, that is fine (idempotent overlap). Note #12's `on_reservation_created` references a non-existent `h.name` column; migration #20 recreates it correctly — never leave #12 as the final definition on a fresh project.
13. `admin_security_hardening_migration.sql` — audit follow-up (see `docs/ADMIN_SECURITY_AUDIT.md`): corrects `house_name`/`user_id` column references in the admin RPCs/triggers, validates owner-decision status in `admin_notify_owner_decision`, revokes EXECUTE on trigger helpers, adds audit triggers for report-status and amenity changes, and re-asserts notification/admin-log client privileges. Run LAST.
14. `house_avatar_migration.sql` — adds `boarding_houses.avatar_url` plus the public `house-avatars` storage bucket used for boarding-house profile pictures. **14a:** immediately after #14, run `house_avatars_owner_only_migration.sql` (QA-03) to restrict bucket writes to houses the caller owns; if #14 is ever re-run afterwards, re-run 14a after it.
15. `landing_read_permissions_migration.sql` — re-asserts the SELECT grants the public landing/property pages and signed-in app need (RLS policies in `policies.sql` already restrict rows; grants alone were missing on fresh projects, causing 42501 errors). Safe to re-run.
16. `account_status_enforcement_migration.sql` — server-side suspension: adds `is_active_account()`, folds it into every non-admin renter/owner RLS policy (admins exempt), validates report targets exist, and adds actor guards so suspended accounts cannot write through SECURITY DEFINER RPCs either.
17. `property_photos_storage_migration.sql` — public `property-photos` bucket (≤5 MB) with owner-of-house upload/update/delete policies, used by the owner photo manager.
18. `performance_indexes_migration.sql` — adds missing FK indexes (`reviews.house_id`, `house_photos(house_id,sort_order)`, `payments.reservation_id`, `tenant_occupancies.room_id`, `house_amenities.amenity_id`). Idempotent.
19. `admin_analytics_rpc_migration.sql` — `admin_daily_stats(p_days)` SECURITY DEFINER aggregation for admin charts (re-checks `is_admin()` server-side). The frontend falls back to per-row fetches until this is applied.
20. `reservation_duplicate_guard_migration.sql` — partial unique index `reservations_renter_room_active_idx` (one active — pending/approved/awaiting_payment/confirmed — request per renter per room; rejects duplicates server-side incl. API calls), plus the corrected owner new-request notification trigger (section 4a of #12 with the `h.name` → `h.house_name` fix). Run the duplicate pre-check query in the file first and resolve any existing duplicate pairs via the Owner Workspace before applying.

21. `room_photos_migration.sql` — per-room photos: `room_photos` table (FK to `rooms`, `storage_path`, `position` 1–6, unique per room+position), BEFORE INSERT trigger capping 6 photos per room server-side, RLS mirroring `house_photos` (public when listing active; owner/admin manage), files in the existing public `property-photos` bucket at `{house_id}/{room_id}/{uuid}.webp`, plus an admin-delete storage policy. The app tolerates this table being absent (pre-migration) by treating rooms as photoless.

22. `profile_redesign_migration.sql` — profile pages redesign: `profiles` gains `avatar_url`, `cover_url`, `bio`, `course`, `year_level`, `highlights` (jsonb array, max 5) with column-level update grants (role/account_status/email stay non-updatable; student rows stay self/admin-readable under existing RLS); `boarding_houses` gains `cover_url`, `tagline`, `house_rules`; new public `profile-images` bucket (5 MB, jpeg/png/webp, own-folder writes). BH covers reuse `property-photos` at `{house_id}/cover/…`. Run after #20 and #21. The app tolerates these columns/bucket being absent (initials + branded default cover).

Run 14–22 after 13, in order. All are idempotent or additive; re-running is safe.

### Applied status (as of the December 2026 remediation audit)

Verified against the live project (`bvtdkbsemeqvsydgbyli`) with anonymous probes:

- **Not yet applied live:** `house_avatar_migration.sql` (`boarding_houses.avatar_url` returned 42703), `landing_read_permissions_migration.sql` (13 tables returned 42501 for anon), and files 16–19 above. Until they are run in the SQL Editor, the landing page shows a friendly error instead of listings and suspended accounts are only blocked in the UI.
- To apply: Supabase Dashboard → SQL Editor → paste each file in order → Run. Then reload the app (hard refresh) and confirm the listing feed loads.
- **Pending (verified by E2E on the QA property, December 2026):** `reservation_duplicate_guard_migration.sql` (#20) is not yet applied — duplicate active requests are currently possible server-side (e.g. three legacy QA pendings for one renter + room), and the owner new-request bell notification does not fire (trigger absent; #20 recreates it corrected). Also observed live: My Reservations → Cancel request fails with the mapped "server is missing something" message, consistent with `renter_cancel_migration.sql` (#7, `cancel_reservation` RPC) not being applied yet.

### Schema files (F-03 canonicalization)

Two schema files exist; treat them as follows:

| File | Contents | Use |
| --- | --- | --- |
| Repo-root `schema.sql` | Full `pg_dump` export: 18 tables (incl. `owner_application_*`), enums, indexes, triggers, views | **Authoritative** for rebuilding a project from scratch |
| `supabase/schema.sql` | Hand-written subset: 15 tables, **missing** `owner_application_documents/reviews/applications` | Reference only — do not use alone for a new project |

Neither file replaces the ordered migrations above on an existing project; apply migrations in order instead.

Authentication: keep **Confirm email disabled** so registration creates a renter account immediately. Never let the frontend set `role`; owner grants happen only inside `review_owner_application`.

[Supabase](https://supabase.com) is an open source Postgres development platform.
