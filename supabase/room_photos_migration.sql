-- ============================================================
-- room_photos_migration.sql  (README order #21)
-- ============================================================
-- Run in the Supabase SQL Editor AFTER reservation_duplicate_guard_migration.sql
-- (#20) and all previous files (see supabase/README.md). Idempotent:
-- safe to re-run. Creates one new table + policies; touches no existing rows.
--
-- WHAT IT DOES
--   1. New normalized table public.room_photos
--      (id, room_id FK -> rooms ON DELETE CASCADE, storage_path,
--       position 1..6, created_at) with unique(room_id, position).
--      One row per photo; no comma-separated URL lists.
--   2. Server-side cap of 6 photos per room: a BEFORE INSERT trigger
--      rejects the 7th row even for direct API calls, not just via UI.
--   3. RLS mirroring house_photos: photos are readable when the parent
--      house listing is active (or by its owner / an admin); only the
--      owning BH owner (or an admin) can insert/update/delete.
--   4. Storage: reuses the existing public `property-photos` bucket.
--      Room files live at {house_id}/{room_id}/{uuid}.webp, so the
--      existing owner-write policies (folder 1 = owned house) apply
--      unchanged. Adds an admin-delete storage policy (admins could
--      previously delete house_photos rows but not the files).
--
-- Storage-file cleanup on photo/room delete is handled by the app
-- (it removes the object before deleting the row, same pattern as
-- house photos). An interrupted delete can leave an orphan file in
-- the bucket; no rows will point at it and it stays invisible.
--
-- AFTER RUNNING -- verify:
--   a) select count(*) from public.room_photos;  -- runs (0 rows ok)
--   b) In the app: owner adds photos to a room (max 6 enforced in UI),
--      a 7th insert via API is rejected, students see the room mosaic
--      on the property page, another owner cannot modify the photos.
-- ============================================================

create table if not exists public.room_photos (
    id uuid primary key default gen_random_uuid(),
    room_id uuid not null references public.rooms(id) on delete cascade,
    storage_path text not null,
    position integer not null check (position between 1 and 6),
    created_at timestamptz not null default now(),
    unique (room_id, position)
);

create index if not exists room_photos_room_position_idx
    on public.room_photos (room_id, position);

-- ------------------------------------------------------------
-- Server-side cap: at most 6 photos per room
-- ------------------------------------------------------------

create or replace function public.room_photos_cap_six()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if (select count(*) from public.room_photos where room_id = NEW.room_id) >= 6 then
        raise exception 'A room can have at most 6 photos.' using errcode = '23514';
    end if;
    return NEW;
end;
$$;

drop trigger if exists room_photos_cap_six_trigger on public.room_photos;
create trigger room_photos_cap_six_trigger
before insert on public.room_photos
for each row execute function public.room_photos_cap_six();

revoke execute on function public.room_photos_cap_six() from public, anon, authenticated;

-- ------------------------------------------------------------
-- Row Level Security (mirrors house_photos)
-- ------------------------------------------------------------

alter table public.room_photos enable row level security;

drop policy if exists "room photos visible with listing" on public.room_photos;
create policy "room photos visible with listing"
on public.room_photos
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.rooms r
        join public.boarding_houses h on h.id = r.house_id
        where r.id = room_id
          and (
              h.listing_status = 'active'
              or h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);

drop policy if exists "owner manage room photos" on public.room_photos;
create policy "owner manage room photos"
on public.room_photos
for all
to authenticated
using (
    exists (
        select 1
        from public.rooms r
        join public.boarding_houses h on h.id = r.house_id
        where r.id = room_id
          and (
              h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
)
with check (
    exists (
        select 1
        from public.rooms r
        join public.boarding_houses h on h.id = r.house_id
        where r.id = room_id
          and (
              h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);

-- ------------------------------------------------------------
-- Storage: admins may delete any property/room photo file
-- (owner write policies from property_photos_storage_migration.sql
--  already cover {house_id}/{room_id}/... paths unchanged)
-- ------------------------------------------------------------

drop policy if exists "admins delete property photos" on storage.objects;
create policy "admins delete property photos"
on storage.objects
for delete
to authenticated
using (
    bucket_id = 'property-photos'
    and public.is_admin()
);

notify pgrst, 'reload schema';
