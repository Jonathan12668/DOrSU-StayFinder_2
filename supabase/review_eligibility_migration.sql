-- DOrSU StayFinder — who may rate a boarding house
-- Run in the Supabase SQL Editor.
--
-- Replaces the old "renter create review" policy, which required a
-- *completed* reservation tied to reservation_id. That locked out current
-- tenants (confirmed, already living there) who are exactly the people
-- whose ratings mean something.
--
-- New rule: you may rate a boarding house only if you are part of it —
-- i.e. you hold a reservation at that house (through its rooms) whose
-- status is 'confirmed' or 'completed' — and the review must reference
-- that reservation, so the rating is always traceable to a real stay.
-- Pending/approved/rejected/cancelled requests do not qualify.
-- (tenant_occupancies has no renter column, so reservations are the
-- eligibility record.)
--
-- Also adds one-review-per-renter-per-house: if this index creation
-- fails on duplicates, delete the extra rows first, then re-run.

drop policy if exists "renter create review" on public.reviews;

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

create unique index if not exists reviews_one_per_renter_house
    on public.reviews (renter_id, house_id)
    where renter_id is not null and house_id is not null;
