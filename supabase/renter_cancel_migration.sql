-- DOrSU StayFinder — renter cancellation
-- Run in the Supabase SQL Editor (after schema.sql / policies.sql / functions.sql).
--
-- Why an RPC: policies.sql revokes direct UPDATE on public.reservations from
-- authenticated clients, so a renter cannot safely cancel by updating the row
-- from the frontend. This SECURITY DEFINER function performs the transition
-- server-side after re-checking that the caller owns the reservation and that
-- its status is still cancellable ('pending' or 'approved').

create or replace function public.cancel_reservation(p_reservation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_renter_id uuid;
    v_status public.reservation_status;
begin
    if auth.uid() is null then
        raise exception 'You must be signed in to cancel a reservation.';
    end if;

    select renter_id, status
      into v_renter_id, v_status
      from public.reservations
     where id = p_reservation_id;

    if not found then
        raise exception 'Reservation not found.';
    end if;

    if v_renter_id is distinct from auth.uid() then
        raise exception 'You can only cancel your own reservation requests.';
    end if;

    if v_status not in ('pending'::public.reservation_status, 'approved'::public.reservation_status) then
        raise exception 'Only pending or approved reservations can be cancelled. This request is %. ', v_status;
    end if;

    update public.reservations
       set status = 'cancelled'::public.reservation_status,
           cancelled_at = now(),
           updated_at = now()
     where id = p_reservation_id;
end;
$$;

revoke all on function public.cancel_reservation(uuid) from public, anon;
grant execute on function public.cancel_reservation(uuid) to authenticated;
