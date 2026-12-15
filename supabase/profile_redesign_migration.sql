-- Profile redesign (#22): user avatar/cover/bio and boarding-house page cover.
-- Run this in the Supabase SQL Editor AFTER
-- reservation_duplicate_guard_migration.sql (#20) and
-- room_photos_migration.sql (#21). Idempotent: safe to re-run.
--
-- 1) profiles: avatar_url / cover_url / bio / course / year_level /
--    highlights. All optional; the UI falls back to initials + a branded
--    default cover when empty. Student profiles stay self/admin-only
--    (existing RLS select policy is unchanged), so course/year_level are
--    private by construction. Updates use column-level GRANTs, mirroring
--    the existing full_name/phone/preferences pattern: role,
--    account_status and email remain impossible for users to change.
-- 2) boarding_houses: cover_url (owner-chosen page cover, distinct from
--    the gallery-synced cover_image), tagline (one-line identity line),
--    house_rules (shown in the public Intro card).
-- 3) New public bucket `profile-images` for user avatars/covers
--    ({owner_id}/… paths, 5 MB, jpeg/png/webp). BH covers reuse the
--    existing `property-photos` bucket at {house_id}/cover/… so the
--    existing owner-write storage policies apply unchanged.

alter table public.profiles
  add column if not exists avatar_url text
    check (avatar_url is null or char_length(avatar_url) <= 2048),
  add column if not exists cover_url text
    check (cover_url is null or char_length(cover_url) <= 2048),
  add column if not exists bio text
    check (bio is null or char_length(bio) <= 160),
  add column if not exists course text
    check (course is null or char_length(course) <= 60),
  add column if not exists year_level text
    check (year_level is null or char_length(year_level) <= 30),
  add column if not exists highlights jsonb not null default '[]'::jsonb
    check (jsonb_typeof(highlights) = 'array' and jsonb_array_length(highlights) <= 5);

alter table public.boarding_houses
  add column if not exists cover_url text
    check (cover_url is null or char_length(cover_url) <= 2048),
  add column if not exists tagline text
    check (tagline is null or char_length(tagline) <= 80),
  add column if not exists house_rules text
    check (house_rules is null or char_length(house_rules) <= 1000);

-- Column-level update grants for the new profile fields (self-update RLS
-- policy "profile update self limited by grants" already restricts rows
-- to id = auth.uid()). Role/account_status/email stay non-grantable.
grant update (avatar_url, cover_url, bio, course, year_level, highlights)
on public.profiles
to authenticated;

grant update (cover_url, tagline, house_rules)
on public.boarding_houses
to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-images',
  'profile-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public read: avatars/covers are profile imagery.
drop policy if exists "profile images public read" on storage.objects;
create policy "profile images public read"
on storage.objects
for select
to public
using (bucket_id = 'profile-images');

-- Users upload into their own folder only ({auth.uid()}/…).
drop policy if exists "users upload own profile image" on storage.objects;
create policy "users upload own profile image"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "users update own profile image" on storage.objects;
create policy "users update own profile image"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "users delete own profile image" on storage.objects;
create policy "users delete own profile image"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

notify pgrst, 'reload schema';
