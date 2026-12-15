-- Suspended-account enforcement (audit F-06).
-- Run in the Supabase SQL Editor AFTER policies.sql (and after
-- review_eligibility_migration.sql / favorites_privileges_migration.sql).
--
-- Problem: suspending a user only blocks the frontend route guards. The
-- user's existing JWT keeps working against PostgREST until it expires,
-- because RLS predicates check auth.uid() / is_admin() but never
-- account_status.
--
-- Fix: public.is_active_account() (SECURITY DEFINER, search_path='')
-- reports whether the CALLER's profile is active. Every non-admin
-- renter/owner policy below is recreated with the same predicate as
-- before, wrapped as:
--     public.is_admin() OR (public.is_active_account() AND <original>)
-- so administrators keep managing suspended accounts, while suspended
-- renters/owners lose direct-API access immediately (existing JWT or not).
--
-- Deliberately unchanged:
--   * profiles SELECT (self/admin): a suspended user can still read their
--     own profile row, so the app can explain the suspension. Self UPDATE
--     is gated below; role/status remain column-grant protected.
--   * all public/anon read policies (active listings, rooms, photos,
--     reviews) — publication state, not account state, governs those.
--   * admin RPCs and admin-manage policies (is_admin() only).
--
-- Definer RPCs bypass RLS, so two BEFORE triggers additionally refuse
-- writes when the ACTOR is a suspended non-admin:
--   * reservations INSERT/UPDATE (covers request_reservation,
--     cancel_reservation, owner_decide_reservation callers),
--   * owner_applications INSERT/UPDATE (covers submit/review RPCs —
--     reviewers are admins and pass via is_admin()),
--   * reviews INSERT (defense in depth behind the insert policy).
-- Service/cron callers have auth.uid() = NULL and are unaffected.

create or replace function public.is_active_account()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.account_status = 'active'
  );
$$;

revoke all on function public.is_active_account() from public;
grant execute on function public.is_active_account() to authenticated;

-- =========================================================
-- PROFILES: self-update requires an active account (admin exempt)
-- =========================================================

drop policy if exists "profile update self limited by grants" on public.profiles;
create policy "profile update self limited by grants"
on public.profiles
for update
to authenticated
using (
    public.is_admin()
    or (id = auth.uid() and public.is_active_account())
)
with check (
    public.is_admin()
    or (id = auth.uid() and public.is_active_account())
);

-- =========================================================
-- BOARDING HOUSES: owner writes require an active account
-- =========================================================

drop policy if exists "owners create own listing" on public.boarding_houses;
create policy "owners create own listing"
on public.boarding_houses
for insert
to authenticated
with check (
    owner_id = auth.uid()
    and public.current_app_role() = 'owner'
    and public.is_active_account()
);

drop policy if exists "owners update own listing" on public.boarding_houses;
create policy "owners update own listing"
on public.boarding_houses
for update
to authenticated
using (
    public.is_admin()
    or (owner_id = auth.uid() and public.is_active_account())
)
with check (
    public.is_admin()
    or (owner_id = auth.uid() and public.is_active_account())
);

drop policy if exists "owners delete own listing" on public.boarding_houses;
create policy "owners delete own listing"
on public.boarding_houses
for delete
to authenticated
using (
    public.is_admin()
    or (owner_id = auth.uid() and public.is_active_account())
);

-- =========================================================
-- OWNER-MANAGED CHILD TABLE POLICIES (rooms, amenities links, photos)
-- =========================================================

drop policy if exists "owner manage rooms" on public.rooms;
create policy "owner manage rooms"
on public.rooms
for all
to authenticated
using (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.boarding_houses h
            where h.id = house_id
              and h.owner_id = auth.uid()
        )
    )
)
with check (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.boarding_houses h
            where h.id = house_id
              and h.owner_id = auth.uid()
        )
    )
);

drop policy if exists "owner manage house amenities" on public.house_amenities;
create policy "owner manage house amenities"
on public.house_amenities
for all
to authenticated
using (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.boarding_houses h
            where h.id = house_id
              and h.owner_id = auth.uid()
        )
    )
)
with check (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.boarding_houses h
            where h.id = house_id
              and h.owner_id = auth.uid()
        )
    )
);

drop policy if exists "owner manage photos" on public.house_photos;
create policy "owner manage photos"
on public.house_photos
for all
to authenticated
using (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.boarding_houses h
            where h.id = house_id
              and h.owner_id = auth.uid()
        )
    )
)
with check (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.boarding_houses h
            where h.id = house_id
              and h.owner_id = auth.uid()
        )
    )
);

drop policy if exists "owner occupancy manage" on public.tenant_occupancies;
create policy "owner occupancy manage"
on public.tenant_occupancies
for all
to authenticated
using (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.rooms r
            join public.boarding_houses h
                on h.id = r.house_id
            where r.id = room_id
              and h.owner_id = auth.uid()
        )
    )
)
with check (
    public.is_admin()
    or (
        created_by = auth.uid()
        and public.is_active_account()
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
-- RENTER DATA: favorites, reservations read, reviews insert
-- =========================================================

drop policy if exists "favorites owner rows" on public.favorites;
create policy "favorites owner rows"
on public.favorites
for all
to authenticated
using (
    public.is_admin()
    or (renter_id = auth.uid() and public.is_active_account())
)
with check (
    public.is_admin()
    or (renter_id = auth.uid() and public.is_active_account())
);

drop policy if exists "reservations renter owner admin read" on public.reservations;
create policy "reservations renter owner admin read"
on public.reservations
for select
to authenticated
using (
    public.is_admin()
    or (
        public.is_active_account()
        and (
            renter_id = auth.uid()
            or exists (
                select 1
                from public.rooms r
                join public.boarding_houses h
                    on h.id = r.house_id
                where r.id = room_id
                  and h.owner_id = auth.uid()
            )
        )
    )
);

drop policy if exists "renter create review if part of house" on public.reviews;
create policy "renter create review if part of house"
on public.reviews
for insert
to authenticated
with check (
    renter_id = auth.uid()
    and public.is_active_account()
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

-- =========================================================
-- REPORTS: reporter read + submit (active account, real target)
-- =========================================================

drop policy if exists "reporter and admin read" on public.reports;
create policy "reporter and admin read"
on public.reports
for select
to authenticated
using (
    public.is_admin()
    or (reporter_id = auth.uid() and public.is_active_account())
);

drop policy if exists "authenticated submit report" on public.reports;
create policy "authenticated submit report"
on public.reports
for insert
to authenticated
with check (
    reporter_id = auth.uid()
    and public.is_active_account()
    and (
        (target_type in ('listing', 'location') and exists (
            select 1 from public.boarding_houses h where h.id = target_id
        ))
        or (target_type = 'review' and exists (
            select 1 from public.reviews rv where rv.id = target_id
        ))
        or (target_type = 'reservation' and exists (
            select 1 from public.reservations r where r.id = target_id
        ))
        or (target_type = 'account' and exists (
            select 1 from public.profiles p where p.id = target_id
        ))
    )
);

-- =========================================================
-- NOTIFICATIONS + OWNER APPLICATIONS: applicant/recipient reads
-- =========================================================

drop policy if exists "notifications recipient" on public.notifications;
create policy "notifications recipient"
on public.notifications
for select
to authenticated
using (
    public.is_admin()
    or (recipient_id = auth.uid() and public.is_active_account())
);

drop policy if exists "notifications recipient update" on public.notifications;
create policy "notifications recipient update"
on public.notifications
for update
to authenticated
using (
    public.is_admin()
    or (recipient_id = auth.uid() and public.is_active_account())
)
with check (
    public.is_admin()
    or (recipient_id = auth.uid() and public.is_active_account())
);

drop policy if exists "owner applications applicant or admin read" on public.owner_applications;
create policy "owner applications applicant or admin read"
on public.owner_applications
for select
to authenticated
using (
    public.is_admin()
    or (user_id = auth.uid() and public.is_active_account())
);

drop policy if exists "owner application documents applicant or admin read" on public.owner_application_documents;
create policy "owner application documents applicant or admin read"
on public.owner_application_documents
for select
to authenticated
using (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.owner_applications a
            where a.id = application_id and a.user_id = auth.uid()
        )
    )
);

drop policy if exists "owner application reviews applicant or admin read" on public.owner_application_reviews;
create policy "owner application reviews applicant or admin read"
on public.owner_application_reviews
for select
to authenticated
using (
    public.is_admin()
    or (
        public.is_active_account()
        and exists (
            select 1
            from public.owner_applications a
            where a.id = application_id and a.user_id = auth.uid()
        )
    )
);

-- =========================================================
-- WRITE GUARDS for SECURITY DEFINER RPC paths (RLS is bypassed there)
-- =========================================================

create or replace function public.guard_active_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and not public.is_admin()
     and not public.is_active_account() then
    raise exception 'This account is not active.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_active_actor() from public, anon, authenticated;

drop trigger if exists reservations_guard_active_actor on public.reservations;
create trigger reservations_guard_active_actor
before insert or update on public.reservations
for each row execute function public.guard_active_actor();

drop trigger if exists owner_applications_guard_active_actor on public.owner_applications;
create trigger owner_applications_guard_active_actor
before insert or update on public.owner_applications
for each row execute function public.guard_active_actor();

drop trigger if exists reviews_guard_active_actor on public.reviews;
create trigger reviews_guard_active_actor
before insert on public.reviews
for each row execute function public.guard_active_actor();

notify pgrst, 'reload schema';
