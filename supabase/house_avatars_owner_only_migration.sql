-- DOrSU StayFinder — QA-03 remediation: house-avatars bucket owner-only writes.
-- Run in the Supabase SQL Editor AFTER house_avatar_migration.sql.
-- Idempotent: safe to re-run.
--
-- Before: insert/update/delete only required the object to live in the
-- caller's own folder ((storage.foldername(name))[1] = auth.uid()), so ANY
-- authenticated user — including renters — could upload/delete avatar files.
--
-- After: writes additionally require
--   * an APPROVED owner account (current_app_role() = 'owner' — the role is
--     stored server-side in profiles and assigned only by admins, never
--     self-selected at signup), and
--   * an active, non-suspended account (is_active_account()), and
--   * ownership of the boarding house named in the file name: objects are
--     stored as {owner_id}/{house_id}-{timestamp}.{ext} (see Workspace.jsx),
--     so the first 36 chars of the file name are the house UUID, verified
--     against boarding_houses.owner_id = auth.uid() in the database.
--     Client-supplied ids are never trusted: the folder is compared to the
--     JWT uid and the house row must actually belong to that uid.
--
-- The public-read policy ("house avatars public read") is intentionally
-- left untouched so published listing avatars keep displaying.
-- This supersedes the three write policies in house_avatar_migration.sql.

drop policy if exists "owners upload own house avatar" on storage.objects;
create policy "owners upload own house avatar"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'house-avatars'
  and public.current_app_role() = 'owner'
  and public.is_active_account()
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1
    from public.boarding_houses h
    where h.id::text = substr((string_to_array(name, '/'))[2], 1, 36)
      and h.owner_id = auth.uid()
  )
);

drop policy if exists "owners update own house avatar" on storage.objects;
create policy "owners update own house avatar"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'house-avatars'
  and public.current_app_role() = 'owner'
  and public.is_active_account()
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1
    from public.boarding_houses h
    where h.id::text = substr((string_to_array(name, '/'))[2], 1, 36)
      and h.owner_id = auth.uid()
  )
)
with check (
  bucket_id = 'house-avatars'
  and public.current_app_role() = 'owner'
  and public.is_active_account()
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1
    from public.boarding_houses h
    where h.id::text = substr((string_to_array(name, '/'))[2], 1, 36)
      and h.owner_id = auth.uid()
  )
);

drop policy if exists "owners delete own house avatar" on storage.objects;
create policy "owners delete own house avatar"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'house-avatars'
  and public.current_app_role() = 'owner'
  and public.is_active_account()
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1
    from public.boarding_houses h
    where h.id::text = substr((string_to_array(name, '/'))[2], 1, 36)
      and h.owner_id = auth.uid()
  )
);

notify pgrst, 'reload schema';
