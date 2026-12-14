
-- =========================================================
-- DOrSU STAYFINDER - ROW LEVEL SECURITY POLICIES
-- =========================================================

-- Role helpers
-- Admin role is read from profiles.
-- Public signup metadata cannot assign privileged roles.

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
    select role
    from public.profiles
    where id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(public.current_app_role() = 'admin', false)
$$;

revoke all on function public.current_app_role() from public;
grant execute on function public.current_app_role() to authenticated;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated, anon;


-- =========================================================
-- ENABLE ROW LEVEL SECURITY
-- =========================================================

do $$
declare
    t text;
begin
    foreach t in array array[
        'profiles',
        'boarding_houses',
        'rooms',
        'amenities',
        'house_amenities',
        'house_photos',
        'favorites',
        'reservations',
        'payments',
        'reviews',
        'reports',
        'tenant_occupancies',
        'admin_logs',
        'notifications',
        'system_settings'
    ]
    loop
        execute format(
            'alter table public.%I enable row level security',
            t
        );
    end loop;
end $$;


-- =========================================================
-- PROFILES
-- =========================================================

create policy "profiles read self or admin"
on public.profiles
for select
to authenticated
using (
    id = auth.uid()
    or public.is_admin()
);

create policy "profile update self limited by grants"
on public.profiles
for update
to authenticated
using (
    id = auth.uid()
    or public.is_admin()
)
with check (
    id = auth.uid()
    or public.is_admin()
);

create policy "profiles admin insert"
on public.profiles
for insert
to authenticated
with check (
    public.is_admin()
    or (
        id = auth.uid()
        and role = 'renter'
    )
);


-- =========================================================
-- BOARDING HOUSES
-- =========================================================

create policy "public active listings"
on public.boarding_houses
for select
to anon, authenticated
using (
    listing_status = 'active'
    or owner_id = auth.uid()
    or public.is_admin()
);

create policy "owners create own listing"
on public.boarding_houses
for insert
to authenticated
with check (
    owner_id = auth.uid()
    and public.current_app_role() = 'owner'
);

create policy "owners update own listing"
on public.boarding_houses
for update
to authenticated
using (
    owner_id = auth.uid()
    or public.is_admin()
)
with check (
    owner_id = auth.uid()
    or public.is_admin()
);

create policy "owners delete own listing"
on public.boarding_houses
for delete
to authenticated
using (
    owner_id = auth.uid()
    or public.is_admin()
);


-- =========================================================
-- ROOMS
-- =========================================================

create policy "rooms public if listing visible or owner"
on public.rooms
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.listing_status = 'active'
              or h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);

create policy "owner manage rooms"
on public.rooms
for all
to authenticated
using (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
)
with check (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);


-- =========================================================
-- PROPERTY FACILITIES
-- =========================================================

create policy "amenities public read"
on public.amenities
for select
to anon, authenticated
using (true);

create policy "house amenities public read"
on public.house_amenities
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.listing_status = 'active'
              or h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);

create policy "owner manage house amenities"
on public.house_amenities
for all
to authenticated
using (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
)
with check (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);


-- =========================================================
-- HOUSE PHOTOS
-- =========================================================

create policy "photos visible with listing"
on public.house_photos
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.listing_status = 'active'
              or h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);

create policy "owner manage photos"
on public.house_photos
for all
to authenticated
using (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
)
with check (
    exists (
        select 1
        from public.boarding_houses h
        where h.id = house_id
          and (
              h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);


-- =========================================================
-- FAVORITES
-- =========================================================

create policy "favorites owner rows"
on public.favorites
for all
to authenticated
using (
    renter_id = auth.uid()
    or public.is_admin()
)
with check (
    renter_id = auth.uid()
    or public.is_admin()
);


-- =========================================================
-- RESERVATIONS
-- =========================================================

create policy "reservations renter owner admin read"
on public.reservations
for select
to authenticated
using (
    renter_id = auth.uid()
    or public.is_admin()
    or exists (
        select 1
        from public.rooms r
        join public.boarding_houses h
            on h.id = r.house_id
        where r.id = room_id
          and h.owner_id = auth.uid()
    )
);

-- IMPORTANT:
-- No direct client INSERT policy is created.
-- Reservation requests must use request_reservation() RPC.

create policy "renter cancel own pending or approved"
on public.reservations
for update
to authenticated
using (
    renter_id = auth.uid()
    or public.is_admin()
    or exists (
        select 1
        from public.rooms r
        join public.boarding_houses h
            on h.id = r.house_id
        where r.id = room_id
          and h.owner_id = auth.uid()
    )
)
with check (
    renter_id = auth.uid()
    or public.is_admin()
    or exists (
        select 1
        from public.rooms r
        join public.boarding_houses h
            on h.id = r.house_id
        where r.id = room_id
          and h.owner_id = auth.uid()
    )
);


-- =========================================================
-- PAYMENTS
-- =========================================================

create policy "payments reservation parties read"
on public.payments
for select
to authenticated
using (
    exists (
        select 1
        from public.reservations x
        left join public.rooms r
            on r.id = x.room_id
        left join public.boarding_houses h
            on h.id = r.house_id
        where x.id = reservation_id
          and (
              x.renter_id = auth.uid()
              or h.owner_id = auth.uid()
              or public.is_admin()
          )
    )
);


-- =========================================================
-- REVIEWS
-- =========================================================

create policy "reviews visible public"
on public.reviews
for select
to anon, authenticated
using (
    review_status = 'visible'
    or renter_id = auth.uid()
    or public.is_admin()
);

-- Only renters who are part of the house (confirmed/completed reservation
-- at that house, referenced by reservation_id) may rate it.
create policy "renter create review if part of house"
on public.reviews
for insert
to authenticated
with check (
    renter_id = auth.uid()
    and exists (
        select 1
        from public.reservations r
        join public.rooms rm on rm.id = r.room_id
        where r.id = reservation_id
          and r.renter_id = auth.uid()
          and rm.house_id = house_id
          and r.status in (
              'confirmed'::public.reservation_status,
              'completed'::public.reservation_status
          )
    )
);

create policy "review owner or admin update"
on public.reviews
for update
to authenticated
using (
    renter_id = auth.uid()
    or public.is_admin()
)
with check (
    renter_id = auth.uid()
    or public.is_admin()
);


-- =========================================================
-- REPORTS
-- =========================================================

create policy "reporter and admin read"
on public.reports
for select
to authenticated
using (
    reporter_id = auth.uid()
    or public.is_admin()
);

create policy "authenticated submit report"
on public.reports
for insert
to authenticated
with check (
    reporter_id = auth.uid()
);

create policy "admin manage reports"
on public.reports
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());


-- =========================================================
-- TENANT OCCUPANCIES
-- =========================================================

-- Owners can manage occupancy records only for rooms
-- belonging to their own boarding houses.
-- Administrators retain full access.

create policy "owner occupancy manage"
on public.tenant_occupancies
for all
to authenticated
using (
    public.is_admin()
    or exists (
        select 1
        from public.rooms r
        join public.boarding_houses h
            on h.id = r.house_id
        where r.id = room_id
          and h.owner_id = auth.uid()
    )
)
with check (
    public.is_admin()
    or (
        created_by = auth.uid()
        and exists (
            select 1
            from public.rooms r
            join public.boarding_houses h
                on h.id = r.house_id
            where r.id = room_id
              and h.owner_id = auth.uid()
        )
    )
);


-- =========================================================
-- ADMIN LOGS
-- =========================================================

create policy "admin logs admin read"
on public.admin_logs
for select
to authenticated
using (public.is_admin());

create policy "admin logs insert admin"
on public.admin_logs
for insert
to authenticated
with check (public.is_admin());


-- =========================================================
-- NOTIFICATIONS
-- =========================================================

create policy "notifications recipient"
on public.notifications
for select
to authenticated
using (
    recipient_id = auth.uid()
    or public.is_admin()
);

create policy "notifications recipient update"
on public.notifications
for update
to authenticated
using (
    recipient_id = auth.uid()
    or public.is_admin()
)
with check (
    recipient_id = auth.uid()
    or public.is_admin()
);


-- =========================================================
-- SYSTEM SETTINGS
-- =========================================================

create policy "settings admin read"
on public.system_settings
for select
to authenticated
using (public.is_admin());


-- =========================================================
-- TABLE PRIVILEGES
-- =========================================================

-- Profiles:
-- Clients cannot change their own role or account status.

revoke update on public.profiles from anon, authenticated;
grant update(full_name, phone)
-- NOTE: preferences column grant lives in profile_preferences_migration.sql
-- (run it AFTER policies.sql so the column exists and the grant survives).
on public.profiles
to authenticated;


-- Reservations:
-- Clients cannot directly create, update, or delete reservations.
-- Trusted SECURITY DEFINER RPCs handle reservation state changes.

revoke insert, update, delete
on public.reservations
from anon, authenticated;


-- Payments:
-- Payment mutations must be handled by trusted server-side logic.

revoke insert, update, delete
on public.payments
from anon, authenticated;


-- Admin logs:
-- Prevent direct client modification.

revoke insert, update, delete
on public.admin_logs
from anon, authenticated;


-- System settings:
-- Only trusted server-side logic can modify settings.

revoke insert, update, delete
on public.system_settings
from anon, authenticated;
