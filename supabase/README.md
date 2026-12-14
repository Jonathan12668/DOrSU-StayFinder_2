# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

## StayFinder SQL files (apply in the Supabase SQL Editor)

Apply only the files whose objects are not already in your project, in this order:

1. `schema.sql` — exported production schema (types, tables, triggers). Also kept at the repo root as `schema.sql`.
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
12. `notifications_center_migration.sql` — adds `notifications.category` + `deleted_at`, timeline indexes, category-mapping trigger, event-producer triggers (reservation submitted/cancelled/confirmed/completed/expired, owner-application & listing admin alerts, listing reports, saved-listing updates), `notify_self` RPC, owner notifications inside `admin_manage_listing`, and `cleanup_old_notifications(90)` retention. Run AFTER `admin_dashboard_migration.sql`.
13. `admin_security_hardening_migration.sql` — audit follow-up (see `docs/ADMIN_SECURITY_AUDIT.md`): corrects `house_name`/`user_id` column references in the admin RPCs/triggers, validates owner-decision status in `admin_notify_owner_decision`, revokes EXECUTE on trigger helpers, adds audit triggers for report-status and amenity changes, and re-asserts notification/admin-log client privileges. Run LAST.

Authentication: keep **Confirm email disabled** so registration creates a renter account immediately. Never let the frontend set `role`; owner grants happen only inside `review_owner_application`.

[Supabase](https://supabase.com) is an open source Postgres development platform.
