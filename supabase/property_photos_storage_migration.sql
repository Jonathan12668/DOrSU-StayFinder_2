-- Property photo storage bucket (audit F-08).
-- Run in the Supabase SQL Editor AFTER policies.sql (needs boarding_houses
-- + RLS) and house_avatar_migration.sql is independent of this file.
--
-- Photos are stored in the PUBLIC bucket `property-photos` because listing
-- photos are public content (same visibility as the rows in house_photos,
-- which anyone may read for active listings). Writes are owner-only:
-- objects live at {house_id}/{filename}, and insert/update/delete require
-- an ACTIVE account that owns that boarding house. The matching
-- house_photos row policies ("owner manage photos", tightened by
-- account_status_enforcement_migration.sql) enforce the same rule for the
-- metadata rows. This bucket is for property photos only — boarding-house
-- avatars use the separate `house-avatars` bucket.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'property-photos',
  'property-photos',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "property photos public read" on storage.objects;
create policy "property photos public read"
on storage.objects
for select
to public
using (bucket_id = 'property-photos');

drop policy if exists "owners upload own property photos" on storage.objects;
create policy "owners upload own property photos"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'property-photos'
  and public.is_active_account()
  and exists (
    select 1
    from public.boarding_houses h
    where h.id::text = (storage.foldername(name))[1]
      and h.owner_id = auth.uid()
  )
);

drop policy if exists "owners update own property photos" on storage.objects;
create policy "owners update own property photos"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'property-photos'
  and public.is_active_account()
  and exists (
    select 1
    from public.boarding_houses h
    where h.id::text = (storage.foldername(name))[1]
      and h.owner_id = auth.uid()
  )
)
with check (
  bucket_id = 'property-photos'
  and public.is_active_account()
  and exists (
    select 1
    from public.boarding_houses h
    where h.id::text = (storage.foldername(name))[1]
      and h.owner_id = auth.uid()
  )
);

drop policy if exists "owners delete own property photos" on storage.objects;
create policy "owners delete own property photos"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'property-photos'
  and public.is_active_account()
  and exists (
    select 1
    from public.boarding_houses h
    where h.id::text = (storage.foldername(name))[1]
      and h.owner_id = auth.uid()
  )
);

notify pgrst, 'reload schema';
