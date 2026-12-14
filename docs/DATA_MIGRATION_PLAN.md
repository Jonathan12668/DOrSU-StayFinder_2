# Legacy MySQL → Supabase PostgreSQL Migration Plan

The supplied archive contains the legacy MySQL schema but no database dump or database credentials. Therefore this package includes a target PostgreSQL schema and a migration mapping, but **does not claim that existing production records were imported**.

1. Back up the MySQL database using phpMyAdmin export or `mysqldump`.
2. Keep the original archive and SQL dump read-only.
3. Create a fresh Supabase project and apply `schema.sql`, `functions.sql`, then `policies.sql` in dependency order.
4. Create Auth users through Supabase Auth. Never copy password hashes blindly; use a reset/re-enrollment flow unless hash compatibility is independently verified.
5. Export legacy tables as CSV and map integer IDs to stable UUIDs in a migration staging area.
6. Import in dependency order: profiles, boarding_houses, rooms, amenities, house_amenities, house_photos, favorites, reservations, payments, reviews, reports, tenant_occupancies, admin_logs.
7. Preserve old numeric IDs in temporary legacy-id mapping columns/table during import; do not assume integer IDs can be cast to UUID.
8. Validate row counts, foreign-key coverage, unique constraints, monetary values, timestamps, and snapshot fields.
9. Run RLS tests using separate renter, owner, and admin accounts.
10. Keep the original database backup until sign-off and a verified restore test.
