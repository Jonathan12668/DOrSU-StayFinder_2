-- DOrSU StayFinder — fix "permission denied for table favorites" (Postgres 42501)
-- Run in the Supabase SQL Editor.
--
-- Why: PostgreSQL checks TWO gates — table privileges (GRANT) first, then
-- Row Level Security policies. policies.sql already creates the
-- "favorites owner rows" RLS policy (renters see/modify only their own rows,
-- admins all rows), but no GRANT was ever issued for favorites, and the
-- exported schema.sql contains no table GRANT statements. So authenticated
-- requests were rejected with "permission denied for table favorites"
-- before RLS was even evaluated.
--
-- This migration issues the missing privileges. RLS remains the actual
-- authorization gate: granting INSERT/UPDATE/DELETE to authenticated does
-- NOT let a renter touch another user's favorites, because the policy's
-- USING / WITH CHECK clauses (renter_id = auth.uid() or is_admin()) still
-- apply to every row. The same baseline SELECT grants are re-issued for the
-- public-read tables so a database restored from schema.sql + policies.sql
-- behaves like the Supabase-default-privileges setup.
--
-- Intentionally NOT granted here (unchanged from policies.sql):
--   reservations / payments / admin_logs / system_settings mutations —
--   those stay revoked for clients and go through SECURITY DEFINER RPCs.

grant select, insert, update, delete on public.favorites to authenticated;

-- Public discovery reads
grant select on public.boarding_houses, public.rooms,
              public.amenities, public.house_amenities, public.house_photos
    to anon, authenticated;

-- Owner-managed rows (RLS policies still scope every row to its owner/admin)
grant select, insert, update, delete
    on public.boarding_houses, public.rooms, public.house_photos, public.house_amenities
    to authenticated;

-- Authenticated reads on the remaining application tables (RLS decides which rows)
grant select on public.profiles, public.tenant_occupancies, public.notifications
    to authenticated;

grant select, insert, update, delete on public.reviews, public.reports to authenticated;
