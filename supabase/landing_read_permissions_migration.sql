-- Landing page read permissions.
-- Run this in the Supabase SQL Editor of the project the frontend points to
-- (after schema.sql + policies.sql + favorites_privileges_migration.sql).
--
-- Why: schema.sql/policies.sql define RLS policies but issue no table
-- GRANTs, so a fresh project denies even policy-allowed reads with
-- "permission denied for table house_amenities" (42501) to anon.
-- This migration (re)asserts the SELECT grants the public landing page,
-- property pages and map need. It does NOT create policies: the existing
-- read policies in policies.sql already restrict rows to active listings
-- (or the owner / an admin), and RLS stays enabled on every table below.
-- It also prevents a partially-applied favorites_privileges_migration.sql
-- from leaving individual embedded tables (house_amenities, house_photos,
-- rooms, reviews) unreadable while boarding_houses itself works, and
-- re-asserts the authenticated SELECT baseline (profiles, reservations,
-- payments, notifications, admin_logs, system_settings) that the signed-in
-- app and admin console read under RLS.

alter table public.boarding_houses enable row level security;
alter table public.rooms          enable row level security;
alter table public.amenities      enable row level security;
alter table public.house_amenities enable row level security;
alter table public.house_photos   enable row level security;
alter table public.reviews        enable row level security;

grant select on public.boarding_houses to anon, authenticated;
grant select on public.rooms           to anon, authenticated;
grant select on public.amenities       to anon, authenticated;
grant select on public.house_amenities to anon, authenticated;
grant select on public.house_photos    to anon, authenticated;
grant select on public.reviews         to anon, authenticated;

-- Favorites are managed by signed-in renters only (own rows via RLS).
grant select, insert, update, delete on public.favorites to authenticated;

-- Authenticated reads the app depends on. RLS still decides which rows a
-- caller can see (own rows, party-to-reservation rows, or admin-only rows
-- for admin_logs/system_settings); these grants only open the gate that
-- Postgres checks before RLS. Mutations stay revoked where policies.sql
-- revoked them (reservations/payments/admin_logs/system_settings are
-- RPC/Edge-Function only).
grant select on public.profiles, public.reservations, public.payments,
              public.notifications, public.tenant_occupancies,
              public.admin_logs, public.system_settings
  to authenticated;
grant select, insert, update, delete on public.reviews, public.reports
  to authenticated;

notify pgrst, 'reload schema';
