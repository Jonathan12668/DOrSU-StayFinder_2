# Manual Supabase Action Checklist — DOrSU StayFinder

**For the project owner. Run in the Supabase SQL Editor, in the order below. Nothing here has been executed for you.**
Labels: **NEW** = created by the 2026-12-15 inspection · **NOT APPLIED** = evidence it has not run live · **UNKNOWN** = no live evidence either way (run the probe first) · **APPLIED (evidenced)** = positive evidence only. Source of live evidence: December 2026 remediation audit probes recorded in `supabase/README.md`, plus E2E behavior recorded in QA sessions. Re-check with the probe queries — they are cheap and definitive.

Golden rules: (1) run files in this order, never out of order where marked order-critical; (2) most files are idempotent — re-running is safe **except `policies.sql`**; (3) after each file, run its verification query before moving on.

---

## 0. Probes first (read-only, run all, note results)

```sql
-- What already exists?
select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and proname in
 ('handle_new_user','request_reservation','owner_decide_reservation','expire_unpaid_reservations',
  'cancel_reservation','submit_owner_application','review_owner_application','admin_daily_stats',
  'admin_set_user_status','admin_set_user_role','admin_manage_listing','notify_self',
  'cleanup_old_notifications','is_active_account');
select tablename, rowsecurity from pg_tables where schemaname='public' order by 1;
select count(*) as policy_count from pg_policies where schemaname='public';
select id, public from storage.buckets order by id;
select column_name, data_type from information_schema.columns
 where table_schema='public' and table_name='boarding_houses'
   and column_name in ('avatar_url','cover_url','tagline','house_rules','latitude','longitude');
select column_name from information_schema.columns where table_schema='public'
   and table_name='profiles'
   and column_name in ('avatar_url','cover_url','bio','course','year_level','highlights','preferences');
select column_name from information_schema.columns where table_schema='public'
   and table_name='notifications' and column_name in ('category','deleted_at');
select indexname from pg_indexes where schemaname='public'
 and indexname in ('reservations_renter_room_active_idx','notifications_recipient_created_idx');
select to_regclass('public.room_photos') as room_photos_table;
```

## 1. Base schema — APPLIED (evidenced: root `schema.sql` is a pg_dump of this project; app works)
- Files: `schema.sql` is the dump (reference). `supabase/schema.sql` is a subset — **do not run it on the live project** (would error on existing objects and lacks 3 tables).
- `supabase/policies.sql` (#2) — APPLIED (evidenced by enforced RLS in E2E). **NOT re-runnable**: 30 plain `CREATE POLICY` with no drop-first (finding F-04). Skip unless the probe shows `policy_count = 0`.
- `supabase/functions.sql` (#3) — APPLIED (reservation RPCs verified E2E). Safe to re-run (CREATE OR REPLACE), but unnecessary.
- `supabase/seed.sql` — amenities seed; safe, optional.

## 2. Owner applications (#4)
- File: `owner_application_migration.sql` — APPLIED (evidenced: application/review flow E2E-verified in QA). Skip; probe: `select proname from pg_proc where proname in ('submit_owner_application','review_owner_application');`

## 3. Map columns (#5)
- File: `map_location_migration.sql` — APPLIED (evidenced: Leaflet pins/directions work). Type will be whichever of numeric/double ran first (F-06, harmless).
- Verify: probe above shows `latitude`,`longitude`.

## 4. Payments (#6) — UNKNOWN
- File: `payment_migration.sql`. Probe:
```sql
select column_name from information_schema.columns where table_schema='public'
 and table_name='payments' and column_name in ('gateway_checkout_id','gateway_checkout_url','updated_at');
```
- If missing, run it. Also deploy edge functions + secrets (see §9). Features depending: Pay via GCash/Maya button.

## 5. Renter cancel (#7) — **NOT APPLIED (verified failing live)**
- File: `renter_cancel_migration.sql`. Safe/idempotent (CREATE OR REPLACE).
- Verify after: `select proname from pg_proc where proname='cancel_reservation';` then test Student → My Reservations → Cancel.
- Depends on: reservations table RLS from #2/#3 era. Run any time.

## 6. Favorites grants (#8) — UNKNOWN
- Probe by behavior: sign in as a renter, save a favorite. If 42501 error, run `favorites_privileges_migration.sql` (grants only, safe).

## 7. Review eligibility (#9) — UNKNOWN (likely applied: reviews were submitted E2E)
- Probe:
```sql
select policyname from pg_policies where schemaname='public' and tablename='reviews';
```
- If the only INSERT policy is the old completed-only one, run `review_eligibility_migration.sql` (drop+create, safe).

## 8. Profile preferences (#10) — UNKNOWN
- Probe above (`preferences` column). If missing, run `profile_preferences_migration.sql` (additive).

## 9. Admin dashboard (#11) — UNKNOWN (likely applied: admin RPCs worked E2E)
- Probe pronames (§0). Run `admin_dashboard_migration.sql` only if `admin_set_user_status` missing. **Order-critical: #11 → #12 → #13.**

## 10. Notifications center (#12 / 12a) — NOT APPLIED or PARTIAL (evidence conflicts — probe decides)
- Evidence: `notifications_category_fix_migration.sql` header states live DB was missing `category` (42703); owner new-request bell does not fire. But admin actions that insert notifications worked in QA, suggesting `category` may exist via 12a.
- Probe: §0 `category`/`deleted_at` columns + `notify_self`/`cleanup_old_notifications` pronames.
- If everything present: skip. If `category` present but producer triggers missing: run full #12 anyway (idempotent, CREATE OR REPLACE) — **then immediately continue to §11→#13 and §14 (#20 fixes #12's `h.name` bug)**. Do NOT run #12 as the last notifications-related file.
- Alternative minimal path: run **12a** (`notifications_category_fix_migration.sql`) only to stop 42703s, and rely on #20 for the reservation-created trigger. Full #12 still recommended for status-change/listing/report producers.

## 11. Admin security hardening (#13) — UNKNOWN, order-critical last of the admin trio
- Probe: `select proname from pg_proc where proname in ('audit_report_status_change','audit_amenity_change');`
- If missing, run AFTER #11 and #12. Its `admin_manage_listing` is the final definition (includes owner notification — verified in file).
- Verify:
```sql
select proname from pg_proc where proname in ('audit_report_status_change','audit_amenity_change','admin_manage_listing');
```

## 12. House avatar (#14) + owner-only bucket fix (#14a) — **NOT APPLIED (42703 in audit)**
- Run `house_avatar_migration.sql`, then immediately `house_avatars_owner_only_migration.sql`.
- Verify: probe shows `avatar_url`; `select id from storage.buckets where id='house-avatars';` returns a row.
- Depends on: #2 policies. Features: house profile pictures.

## 13. Landing read grants (#15) — NOT APPLIED per audit (42501 anon probes)
- Run `landing_read_permissions_migration.sql` (grants only, safe to re-run).
- Verify: open the site signed-out in a private window — listings should load.

## 14. Duplicate-reservation guard (#20) — **NOT APPLIED (confirmed)** ★ run after clearing duplicates
- **PRE-CHECK FIRST** (blocking; in the file at lines 27–34):
```sql
select renter_id, room_id, count(*)
from public.reservations
where status in ('pending','approved','awaiting_payment','confirmed')
group by renter_id, room_id having count(*) > 1;
```
- If rows return: open Owner Workspace → Reservation requests for the affected house and **reject the duplicate legacy pendings** (keep one) until the query returns 0 rows. (Known case from QA: 3 legacy pendings, 1 renter + 1 room.)
- Then run `reservation_duplicate_guard_migration.sql`. It creates the partial unique index (will fail loudly if duplicates remain — that's the guard working) and installs the corrected owner-notification trigger (supersedes #12's buggy `h.name` version).
- Verify: `select indexname from pg_indexes where indexname='reservations_renter_room_active_idx';` + duplicate request now rejected server-side.
- Depends on: #12 ideally before (order in file), but #20 alone also fixes the trigger.

## 15. Suspension enforcement (#16) — UNKNOWN (audit: not applied)
- Probe behavior: suspend a test renter in Admin → Users, then try an API write with their token. If it still works, run `account_status_enforcement_migration.sql` (drop+create policies, re-runnable).
- Verify: suspended test account loses API access immediately; admins unaffected.

## 16. Property photos storage (#17) — UNKNOWN (bucket likely exists: uploads E2E-verified)
- Probe: `select id from storage.buckets where id='property-photos';` Run file only if missing.

## 17. Performance indexes (#18) — UNKNOWN, harmless
- Run any time (IF NOT EXISTS). Verify: `select indexname from pg_indexes where schemaname='public' and indexname like '%_idx' order by 1;`

## 18. Admin analytics RPC (#19) — UNKNOWN
- Probe proname `admin_daily_stats`. If missing, run `admin_analytics_rpc_migration.sql`. Frontend falls back gracefully until then.

## 19. Room photos (#21) — **NOT APPLIED** (created this project; run after #20)
- File: `room_photos_migration.sql` (new table + RLS enabled + 6-photo trigger + storage policies; idempotent).
- Verify: `select to_regclass('public.room_photos');` → non-null; then owner uploads a room photo (≤6) and it shows on Discover/Property.
- Depends on: rooms table; reuses `property-photos` bucket (#17).

## 20. Profile redesign (#22) — **NOT APPLIED** (run after #20 + #21)
- File: `profile_redesign_migration.sql` (additive columns + column UPDATE grants; `profile-images` bucket 5 MB own-folder).
- Verify: probe columns; `select id from storage.buckets where id='profile-images';`
- Features unlocked: avatar/cover uploads + crop, bio/course/year/highlights, BH cover/tagline/house-rules editing on the public page.

## 21. Scheduler (NEW, optional) — `expire_scheduler_setup.sql`
- File created by this inspection, **inactive** (cron lines commented). To enable: confirm `expire_unpaid_reservations` proname exists, enable pg_cron extension, uncomment lines, run file, run its verification query. Optionally also the notifications cleanup job after #12.
- Features: automatic expiry of stale `awaiting_payment` requests.

## 22. Edge functions (PayMongo) — deployment UNVERIFIED
- Deploy `supabase/functions/create-paymongo-checkout` and `paymongo-webhook`; set secrets `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, `APP_BASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (auto), `SUPABASE_URL` (auto); point PayMongo webhook at the deployed function URL. Test in PayMongo test mode before real payments.

## 23. Final regression pass (after all applies)
Signed-out: Discover lists houses, map loads (CARTO key via env or OSM fallback, no black tiles). Renter: register (no email confirm), favorite, reserve (double-submit = one request, duplicate-second-request rejected), cancel, pay (once §22 done), rate after confirmed stay. Owner: application→approval→login as owner, post house + rooms + room photos, approve/reject, analytics. Admin: suspend test user (immediate API denial), role change guard (cannot demote self), listings suspend, reports resolve, audit/activity logs populate.

---

## Migration map (dependency order, overlaps, status)

| # | File | Creates / changes | Depends on | Overlaps / conflicts | Status label |
|---|---|---|---|---|---|
| 1 | `schema.sql` (root dump) / `supabase/schema.sql` (subset) | 18 tables / 15 tables, enums | — | Subset missing `owner_application_*`, no RLS enables; dump is authoritative | APPLIED (evidenced) / subset = reference only |
| 2 | `policies.sql` | RLS enables (DO block over all tables, line 66), 30 policies, helpers `is_admin`/`current_app_role` | 1 | Policies replaced later by #16; **not re-runnable** | APPLIED (evidenced) |
| 3 | `functions.sql` | `handle_new_user`, `request_reservation`, `owner_decide_reservation`, `expire_unpaid_reservations`, dashboard view | 1, 2 | — | APPLIED (evidenced) |
| 4 | `owner_application_migration.sql` | 3 tables, private bucket, 2 RPCs | 1–3 | Read policies re-created by #16 | APPLIED (evidenced) |
| 5 | `map_location_migration.sql` | lat/lng columns (double) | 1 | Type vs dump `numeric(10,7)` (F-06) | APPLIED (evidenced) |
| 6 | `payment_migration.sql` | payments columns + updated_at trigger | 1 | — | UNKNOWN |
| 7 | `renter_cancel_migration.sql` | `cancel_reservation` RPC | 1–3 | — | **NOT APPLIED** |
| 8 | `favorites_privileges_migration.sql` | table GRANTs for favorites | 1, 2 | — | UNKNOWN |
| 9 | `review_eligibility_migration.sql` | replaces review INSERT policy | 2 | Same policy name in #2 and #16 | UNKNOWN |
| 10 | `profile_preferences_migration.sql` | `profiles.preferences` + grant | 2 | — | UNKNOWN |
| 11 | `admin_dashboard_migration.sql` | 4 admin RPCs + admin_logs writes + amenities admin policy | 1–3 | `admin_manage_listing` redefined by #12, #13 | UNKNOWN (likely applied) |
| 12 | `notifications_center_migration.sql` | category/deleted_at, indexes, 11 functions, producer triggers, `notify_self`, cleanup | 11 (admin RPC) | **Bug:** `on_reservation_created` uses `h.name` (line 140) — fixed by #20. `admin_manage_listing` redefined | NOT APPLIED/PARTIAL |
| 12a | `notifications_category_fix_migration.sql` | subset of #12: columns, category trigger+function, indexes, update policy | 1 | Duplicates #12 objects (idempotent overlap); safe either order vs #12 | UNKNOWN |
| 13 | `admin_security_hardening_migration.sql` | corrected admin RPCs (7 fns), audit triggers, EXECUTE revokes | 11, 12 | Final `admin_manage_listing` definition; running #12 after #13 regresses it | UNKNOWN |
| 14 | `house_avatar_migration.sql` | `avatar_url` + `house-avatars` bucket + 3 policies | 1, 2 | Policies replaced by 14a | **NOT APPLIED** |
| 14a | `house_avatars_owner_only_migration.sql` | owner-only bucket write policies | 14 | Must run after every #14 run | NOT APPLIED (follows 14) |
| 15 | `landing_read_permissions_migration.sql` | SELECT grants (anon/authenticated) | 1, 2, 8 | — | **NOT APPLIED** (audit) |
| 16 | `account_status_enforcement_migration.sql` | `is_active_account()`, `guard_active_actor`, policy rewrites | 2, 4, 8, 9 | Drops+recreates ~21 policies from #2/#4/#9 with active-account checks — intended replacement, order-critical after them | UNKNOWN |
| 17 | `property_photos_storage_migration.sql` | `property-photos` bucket (public, 5 MB) + policies | 1, 2 | #21 adds one more policy to this bucket | UNKNOWN |
| 18 | `performance_indexes_migration.sql` | 5 FK indexes (IF NOT EXISTS) | 1 | Names mirror dump indexes | UNKNOWN |
| 19 | `admin_analytics_rpc_migration.sql` | `admin_daily_stats` RPC | 1 | Client fallback exists | UNKNOWN |
| 20 | `reservation_duplicate_guard_migration.sql` | partial unique index + corrected `on_reservation_created` + trigger | 12 (replaces its function) | Supersedes #12 trigger definition | **NOT APPLIED** |
| 21 | `room_photos_migration.sql` | `room_photos` table (RLS on), cap trigger, policies, bucket policy | 1 (rooms), 17 | — | **NOT APPLIED** |
| 22 | `profile_redesign_migration.sql` | profile/BH columns + column grants, `profile-images` bucket | 2 (policies/grants model), 20, 21 per header | — | **NOT APPLIED** |
| NEW | `expire_scheduler_setup.sql` | (inactive) pg_cron jobs for expiry/cleanup | 3, 12 | — | NEW — inactive until uncommented |

Code↔schema mismatches (both directions):
- Code expects, DB may lack: `room_photos` (#21), profile/BH fields + `profile-images` (#22), `boarding_houses.avatar_url` (#14), `notifications.category/deleted_at` (#12), `cancel_reservation` (#7), `admin_daily_stats` (#19). App tolerates all except #7 (cancel shows mapped error) and #12-columns (notifications pre-12a would 42703 → friendly error).
- DB has, code never sets/reads: `reservation_status='refunded'`, payment_status `refunded`/`not_configured` (display-only), `system_settings` table (zero `src/` references), `dashboard_summary` view from #3 (zero `src/` references; AdminOverview uses live count queries instead). All harmless; candidates for a future tidy decision, kept for now.
- Tables without RLS: none in dump (all 18 enabled); `room_photos` enabled by #21 (line 77).
