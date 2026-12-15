-- Boarding house profile pictures (avatars).
-- Run this in the Supabase SQL Editor after schema.sql + policies.sql.
--
-- 1) avatar_url lives on boarding_houses (one profile picture per house;
--    an owner may own several houses). Nullable: the UI falls back to the
--    house initials when it is empty.
-- 2) Public storage bucket `house-avatars` for the images themselves.
--    Objects are stored as {owner_id}/{house_id}-{timestamp}.{ext} so the
--    first path segment is always the uploading owner's user id.

alter table public.boarding_houses
  add column if not exists avatar_url text
  check (avatar_url is null or char_length(avatar_url) <= 2048);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'house-avatars',
  'house-avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public read: avatars of published listings are public profile images.
drop policy if exists "house avatars public read" on storage.objects;
create policy "house avatars public read"
on storage.objects
for select
to public
using (bucket_id = 'house-avatars');

-- Owners upload into their own folder only.
drop policy if exists "owners upload own house avatar" on storage.objects;
create policy "owners upload own house avatar"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'house-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Owners replace their own avatars (needed for upsert/replace flows).
drop policy if exists "owners update own house avatar" on storage.objects;
create policy "owners update own house avatar"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'house-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'house-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Owners delete their own avatars.
drop policy if exists "owners delete own house avatar" on storage.objects;
create policy "owners delete own house avatar"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'house-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

notify pgrst, 'reload schema';
