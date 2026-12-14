-- DOrSU StayFinder — Notifications Center
-- Run in the Supabase SQL Editor.
--
-- Extends public.notifications with category + soft delete, indexes the
-- per-user timeline, and adds server-side event producers (triggers and
-- RPCs) so every important event lands in the recipient's history:
--   student : reservation submitted/approved/rejected/cancelled/confirmed,
--             saved-listing updates, account/password changes (notify_self)
--   owner   : new reservation request, request cancelled, listing
--             verified/published/unpublished/flagged, application decisions
--   admin   : new owner applications, new listings, reported listings
-- Clients may only SELECT/UPDATE their own rows (existing RLS policies);
-- inserts happen here or in the existing SECURITY DEFINER RPCs.
-- Cleanup: cleanup_old_notifications() hard-deletes read items older
-- than 90 days — schedule with pg_cron if desired (see bottom).

-- =========================================================
-- 1. COLUMNS + CATEGORY BACKFILL
-- =========================================================

alter table public.notifications
    add column if not exists category text not null default 'system'
        check (category in ('reservation', 'listing', 'account', 'system')),
    add column if not exists deleted_at timestamptz;

update public.notifications
set category = case
    when notification_type like 'reservation_%' or notification_type like 'payment_%' then 'reservation'
    when notification_type like 'listing_%' or notification_type like 'house_%'
         or notification_type like 'saved_%' or notification_type like 'favorite_%' then 'listing'
    when notification_type like 'owner_application_%' or notification_type like 'account_%'
         or notification_type like 'password_%' or notification_type like 'profile_%'
         or notification_type like 'security_%' then 'account'
    else 'system'
end
where category = 'system';

-- =========================================================
-- 2. INDEXES for the per-user timeline (read_at doubles as is_read)
-- =========================================================

create index if not exists notifications_recipient_created_idx
    on public.notifications (recipient_id, created_at desc)
    where deleted_at is null;

create index if not exists notifications_recipient_read_idx
    on public.notifications (recipient_id, read_at, created_at desc)
    where deleted_at is null;

create index if not exists notifications_recipient_category_idx
    on public.notifications (recipient_id, category, created_at desc)
    where deleted_at is null;

-- Clients can soft-delete / mark-read ONLY their own rows (RLS below).
grant select on public.notifications to authenticated;
grant update (read_at, deleted_at) on public.notifications to authenticated;

-- Belt-and-braces: recipient update policy already exists in policies.sql,
-- but re-assert it so this migration is safe to run standalone.
drop policy if exists "notifications recipient update own" on public.notifications;
create policy "notifications recipient update own"
on public.notifications
for update
to authenticated
using (recipient_id = auth.uid())
with check (recipient_id = auth.uid());

-- =========================================================
-- 3. CATEGORY AUTO-MAPPING for existing RPC inserts that omit it
-- =========================================================

create or replace function public.notifications_set_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    mapped text;
begin
    mapped := case
        when NEW.notification_type like 'reservation_%' or NEW.notification_type like 'payment_%' then 'reservation'
        when NEW.notification_type like 'listing_%' or NEW.notification_type like 'house_%'
             or NEW.notification_type like 'saved_%' or NEW.notification_type like 'favorite_%' then 'listing'
        when NEW.notification_type like 'owner_application_%' or NEW.notification_type like 'account_%'
             or NEW.notification_type like 'password_%' or NEW.notification_type like 'profile_%'
             or NEW.notification_type like 'security_%' then 'account'
        else null
    end;
    if mapped is not null and (NEW.category is null or NEW.category = 'system') then
        NEW.category := mapped;
    end if;
    return NEW;
end;
$$;

drop trigger if exists notifications_set_category_trg on public.notifications;
create trigger notifications_set_category_trg
before insert or update of notification_type on public.notifications
for each row execute function public.notifications_set_category();

-- =========================================================
-- 4. EVENT PRODUCERS
-- =========================================================

create or replace function public.notify_all_admins(
    p_title text, p_body text, p_type text, p_category text, p_related_id uuid, p_dedupe_prefix text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    admin_id uuid;
begin
    for admin_id in select id from public.profiles where role = 'admin'::public.app_role loop
        insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
        values (
            admin_id, p_title, p_body, p_type, p_category, p_related_id,
            p_dedupe_prefix || ':' || admin_id::text
        )
        on conflict (dedupe_key) do nothing;
    end loop;
end;
$$;
revoke all on function public.notify_all_admins(text, text, text, text, uuid, text) from public;

-- 4a. Owner: new reservation request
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
    select h.owner_id, h.name into v_owner, v_house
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

-- 4b. Student/owner: transitions not covered by owner_decide RPC
--     (cancelled by either side, confirmed after payment, completed, expired)
create or replace function public.on_reservation_status_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_owner uuid;
begin
    if NEW.status = OLD.status then
        return NEW;
    end if;
    select h.owner_id into v_owner
    from public.rooms r
    join public.boarding_houses h on h.id = r.house_id
    where r.id = NEW.room_id;

    if NEW.status = 'cancelled' then
        insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
        values (NEW.renter_id, 'Reservation cancelled',
                format('Your reservation at %s was cancelled.', coalesce(NEW.house_name_snapshot, 'the property')),
                'reservation_cancelled', 'reservation', NEW.id, 'cancelled:' || NEW.id::text)
        on conflict (dedupe_key) do nothing;
        if v_owner is not null then
            insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
            values (v_owner, 'Reservation cancelled',
                    format('%s cancelled their reservation at %s.', coalesce(NEW.renter_name_snapshot, 'A student'), coalesce(NEW.house_name_snapshot, 'your property')),
                    'reservation_cancelled_owner', 'reservation', NEW.id, 'owner-cancelled:' || NEW.id::text)
            on conflict (dedupe_key) do nothing;
        end if;
    elsif NEW.status = 'confirmed' then
        insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
        values (NEW.renter_id, 'Reservation confirmed',
                format('Your stay at %s is confirmed. See you on move-in day!', coalesce(NEW.house_name_snapshot, 'the property')),
                'reservation_confirmed', 'reservation', NEW.id, 'confirmed:' || NEW.id::text)
        on conflict (dedupe_key) do nothing;
    elsif NEW.status = 'completed' then
        insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
        values (NEW.renter_id, 'Stay completed',
                format('Your stay at %s has ended. You can now rate the property.', coalesce(NEW.house_name_snapshot, 'the property')),
                'reservation_completed', 'reservation', NEW.id, 'completed:' || NEW.id::text)
        on conflict (dedupe_key) do nothing;
    elsif NEW.status = 'expired' then
        insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
        values (NEW.renter_id, 'Reservation expired',
                format('Your pending reservation at %s expired before payment.', coalesce(NEW.house_name_snapshot, 'the property')),
                'reservation_expired', 'reservation', NEW.id, 'expired:' || NEW.id::text)
        on conflict (dedupe_key) do nothing;
    end if;
    return NEW;
end;
$$;

drop trigger if exists reservations_notify_status on public.reservations;
create trigger reservations_notify_status
after update of status on public.reservations
for each row execute function public.on_reservation_status_changed();

-- 4c. Admins: new owner applications
create or replace function public.on_owner_application_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    perform public.notify_all_admins(
        'New owner application',
        format('%s applied to become a boarding house owner.', coalesce(NEW.applicant_full_name, 'An applicant')),
        'owner_application_submitted', 'account', NEW.id,
        'admin-owner-application:' || NEW.id::text
    );
    return NEW;
end;
$$;

drop trigger if exists owner_applications_notify_admins on public.owner_applications;
create trigger owner_applications_notify_admins
after insert on public.owner_applications
for each row execute function public.on_owner_application_created();

-- 4d. Admins: new listings awaiting verification
create or replace function public.on_listing_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    perform public.notify_all_admins(
        'New listing awaiting verification',
        format('%s was listed in %s and needs location verification.', coalesce(NEW.house_name, 'A boarding house'), coalesce(NEW.barangay, 'an unspecified barangay')),
        'listing_awaiting_verification', 'listing', NEW.id,
        'admin-new-listing:' || NEW.id::text
    );
    return NEW;
end;
$$;

drop trigger if exists listings_notify_admins on public.boarding_houses;
create trigger listings_notify_admins
after insert on public.boarding_houses
for each row execute function public.on_listing_created();

-- 4e. Admins: reported listings
create or replace function public.on_listing_reported()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_name text;
begin
    if NEW.target_type <> 'listing' then
        return NEW;
    end if;
    select house_name into v_name from public.boarding_houses where id = NEW.target_id;
    perform public.notify_all_admins(
        'Listing reported',
        format('%s was reported: %s', coalesce(v_name, 'A listing'), left(coalesce(NEW.reason, 'No reason given'), 200)),
        'listing_reported', 'listing', NEW.target_id,
        'admin-listing-report:' || NEW.id::text
    );
    return NEW;
end;
$$;

drop trigger if exists reports_notify_admins on public.reports;
create trigger reports_notify_admins
after insert on public.reports
for each row execute function public.on_listing_reported();

-- 4f. Students who saved a house that stops being available
create or replace function public.on_listing_availability_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    fav record;
begin
    if NEW.listing_status = OLD.listing_status then
        return NEW;
    end if;
    if NEW.listing_status in ('hidden', 'suspended', 'archived', 'inactive') and OLD.listing_status = 'active' then
        for fav in select renter_id from public.favorites where house_id = NEW.id loop
            insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
            values (
                fav.renter_id,
                'Saved listing update',
                format('%s is no longer available.', coalesce(NEW.house_name, 'A saved boarding house')),
                'saved_listing_unavailable', 'listing', NEW.id,
                'saved-unavailable:' || NEW.id::text || ':' || fav.renter_id::text || ':' || NEW.listing_status || ':' || to_char(now(), 'YYYYMMDD')
            )
            on conflict (dedupe_key) do nothing;
        end loop;
    end if;
    return NEW;
end;
$$;

drop trigger if exists listings_notify_favoriters on public.boarding_houses;
create trigger listings_notify_favoriters
after update of listing_status on public.boarding_houses
for each row execute function public.on_listing_availability_changed();

-- =========================================================
-- 5. notify_self — account events from the client (password/profile)
--    Recipient is forced to auth.uid(); length-validated; category-checked.
-- =========================================================

create or replace function public.notify_self(
    p_title text,
    p_body text,
    p_type text,
    p_category text default 'account',
    p_related_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is null then
        raise exception 'You must be signed in.';
    end if;
    if length(coalesce(p_title, '')) not between 1 and 120 then
        raise exception 'Notification title must be 1–120 characters.';
    end if;
    if length(coalesce(p_body, '')) not between 1 and 1000 then
        raise exception 'Notification body must be 1–1000 characters.';
    end if;
    if p_category not in ('reservation', 'listing', 'account', 'system') then
        raise exception 'Invalid notification category: %.', p_category;
    end if;

    insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
    values (
        auth.uid(),
        p_title,
        p_body,
        left(coalesce(p_type, 'account_event'), 60),
        p_category,
        p_related_id,
        'self:' || auth.uid()::text || ':' || left(coalesce(p_type, 'account_event'), 40) || ':' || to_char(now(), 'YYYYMMDDHH24MISSMS')
    );
end;
$$;

revoke all on function public.notify_self(text, text, text, text, uuid) from public;
grant execute on function public.notify_self(text, text, text, text, uuid) to authenticated;

-- =========================================================
-- 6. admin_manage_listing: also notify the owner (replaces prior version)
-- =========================================================

create or replace function public.admin_manage_listing(p_house_id uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_name text;
    v_owner uuid;
    v_titles jsonb := jsonb_build_object(
        'verify', 'Listing verified',
        'unpublish', 'Listing unpublished',
        'republish', 'Listing published',
        'flag', 'Listing flagged',
        'delete', 'Listing removed'
    );
    v_bodies jsonb := jsonb_build_object(
        'verify', 'An administrator verified your listing location.',
        'unpublish', 'An administrator unpublished your listing. It is hidden from renters until republished.',
        'republish', 'An administrator republished your listing.',
        'flag', 'An administrator flagged your listing and suspended it pending review.',
        'delete', 'An administrator removed your listing from StayFinder.'
    );
begin
    if not public.is_admin() then
        raise exception 'Only administrators can manage listings.';
    end if;
    if p_action not in ('verify', 'unpublish', 'republish', 'flag', 'delete') then
        raise exception 'Unknown listing action: %.', p_action;
    end if;

    select house_name, owner_id into v_name, v_owner
    from public.boarding_houses
    where id = p_house_id;

    if not found then
        raise exception 'Listing not found.';
    end if;

    if p_action = 'verify' then
        update public.boarding_houses set location_verified = true, updated_at = now() where id = p_house_id;
    elsif p_action = 'unpublish' then
        update public.boarding_houses set listing_status = 'hidden', updated_at = now() where id = p_house_id;
    elsif p_action = 'republish' then
        update public.boarding_houses set listing_status = 'active', updated_at = now() where id = p_house_id;
    elsif p_action = 'flag' then
        update public.boarding_houses set listing_status = 'suspended', updated_at = now() where id = p_house_id;
    else
        delete from public.boarding_houses where id = p_house_id;
    end if;

    insert into public.admin_logs (admin_id, action, target_type, target_id, details)
    values (auth.uid(), 'listing_' || p_action, 'listing', p_house_id,
            jsonb_build_object('name', v_name, 'action', p_action));

    if v_owner is not null then
        insert into public.notifications (recipient_id, title, body, notification_type, category, related_id, dedupe_key)
        values (
            v_owner,
            v_titles ->> p_action,
            format('%s — %s', coalesce(v_name, 'Your listing'), v_bodies ->> p_action),
            'listing_' || p_action,
            'listing',
            p_house_id,
            'listing-action:' || p_house_id::text || ':' || p_action || ':' || to_char(now(), 'YYYYMMDDHH24MISSMS')
        )
        on conflict (dedupe_key) do nothing;
    end if;
end;
$$;

revoke all on function public.admin_manage_listing(uuid, text) from public;
grant execute on function public.admin_manage_listing(uuid, text) to authenticated;

-- =========================================================
-- 7. RETENTION: hard-delete read notifications older than 90 days.
--    Run manually, or schedule (optional, needs pg_cron extension):
--      select cron.schedule('cleanup-notifications', '0 3 * * *',
--        $$ select public.cleanup_old_notifications(90); $$);
-- =========================================================

create or replace function public.cleanup_old_notifications(p_days integer default 90)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
    deleted_count integer;
begin
    delete from public.notifications
    where read_at is not null
      and created_at < now() - make_interval(days => greatest(p_days, 1));
    get diagnostics deleted_count = row_count;
    return deleted_count;
end;
$$;

revoke all on function public.cleanup_old_notifications(integer) from public;
