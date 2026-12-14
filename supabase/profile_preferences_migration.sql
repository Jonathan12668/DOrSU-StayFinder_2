-- DOrSU StayFinder — persist account preferences on the profile row
-- Run in the Supabase SQL Editor.
--
-- profiles previously had no preferences storage, so the dashboard's
-- Account Preferences toggles had nowhere to save. This adds a jsonb
-- column (e.g. {"email_notifications": true, "reservation_status_emails":
-- true, "show_name_on_reviews": true}) and the column-level UPDATE grant
-- to match the existing full_name/phone grants. Row access stays governed
-- by the existing RLS policies: users update only their own row
-- (id = auth.uid()) or admins any row. Passwords are never stored here —
-- Supabase Auth hashes them internally.

alter table public.profiles
    add column if not exists preferences jsonb not null default '{}'::jsonb;

grant update (preferences) on public.profiles to authenticated;
