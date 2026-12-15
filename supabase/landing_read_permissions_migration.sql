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
-- rooms, reviews) unreadable while boarding_houses itself works.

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
grant select, insert, delete on public.favorites to authenticated;

notify pgrst, 'reload schema';
