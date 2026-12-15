-- ============================================================
-- reservation_duplicate_guard_migration.sql  (README order #20)
-- ============================================================
-- Run in the Supabase SQL Editor AFTER the previous files
-- (see supabase/README.md). Idempotent: safe to re-run.
-- This file only ADDS a unique index and (re)creates one trigger
-- function; it does not modify or delete any existing rows.
--
-- WHAT IT DOES
--   1. Server-side duplicate guard: a renter can hold at most ONE
--      active reservation request per room. Active = pending,
--      approved, awaiting_payment, confirmed. Cancelled / rejected /
--      expired / completed requests do not block a new request.
--      Enforced by a partial unique index, so it holds for the UI,
--      a second tab, and direct API calls alike. The frontend maps
--      the resulting 23505 rejection to "You already have an active
--      request for this room. Track it in My reservations."
--   2. Owner notification on new requests: (re)creates the
--      reservations_notify_created trigger from
--      notifications_center_migration.sql section 4a with a fix --
--      the original selected h.name, but the column is house_name,
--      so the trigger could never run. Verified missing live by E2E
--      on 2026-12-15: after a student submitted a request, the
--      owner's bell showed "You're all caught up." while the request
--      itself appeared correctly in the Owner Workspace.
--
-- BEFORE RUNNING -- duplicate pre-check (run this query FIRST):
--
--   select renter_id, room_id, count(*) as active_requests
--   from public.reservations
--   where status in ('pending','approved','awaiting_payment','confirmed')
--     and renter_id is not null and room_id is not null
--   group by renter_id, room_id
--   having count(*) > 1
--   order by active_requests desc;
--
--   If this returns rows, section 1 will fail with a duplicate-key
--   error until the extras are resolved -- they cannot coexist with
--   the index. Resolve each pair in the app: owner workspace ->
--   Reservation requests -> Reject the extra request(s) (or the
--   renter cancels via My Reservations -> Cancel request; note that
--   needs renter_cancel_migration.sql #7 applied -- if that button
--   reports "The server is missing something...", apply #7 first).
--   Then re-run this file.
--   (Known example at time of writing: three legacy QA pendings for
--   the same renter + room + move-in date on the QA test property.)
--
-- AFTER RUNNING -- verify:
--   a) The pre-check above returns no rows.
--   b) As a student who already has a pending request for a room,
--      submitting again (app, second tab, or API) is rejected and
--      the app shows the "already have an active request" message.
--   c) A new request notifies the property owner (bell badge +
--      "New reservation request" entry).
-- ============================================================

-- ------------------------------------------------------------
-- 1. One active request per renter per room (partial unique index)
-- ------------------------------------------------------------

create unique index if not exists reservations_renter_room_active_idx
    on public.reservations (renter_id, room_id)
    where status in ('pending', 'approved', 'awaiting_payment', 'confirmed')
      and renter_id is not null
      and room_id is not null;

-- ------------------------------------------------------------
-- 2. Owner notification when a reservation is created
--    (notifications_center_migration.sql 4a, corrected:
--     h.name -> h.house_name, plus a room_id guard)
-- ------------------------------------------------------------

create or replace function public.on_reservation_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_owner uuid;
    v_house text;
begin
    if NEW.room_id is null then
        return NEW;
    end if;

    select h.owner_id, h.house_name into v_owner, v_house
    from public.rooms r
    join public.boarding_houses h on h.id = r.house_id
    where r.id = NEW.room_id;

    if v_owner is not null and v_owner <> NEW.renter_id then
        insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
        values (
            v_owner,
            'New reservation request',
            format('%s requested to stay at %s (move-in %s).', coalesce(NEW.renter_name_snapshot, 'A student'), coalesce(v_house, NEW.house_name_snapshot, 'your property'), coalesce(NEW.move_in_date::text, 'date TBD')),
            'reservation_submitted',
            'reservation',
            NEW.id,
            'owner-request:' || NEW.id::text
        )
        on conflict (dedupe_key) do nothing;
    end if;
    return NEW;
end;
$$;

drop trigger if exists reservations_notify_created on public.reservations;
create trigger reservations_notify_created
after insert on public.reservations
for each row execute function public.on_reservation_created();
