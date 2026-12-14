-- DOrSU StayFinder — Admin security hardening (audit follow-up)
-- Run in the Supabase SQL Editor, AFTER admin_dashboard_migration.sql
-- and notifications_center_migration.sql.
--
-- Fixes confirmed in the admin security audit:
-- 1. Trigger/helper function EXECUTE was never revoked, so they sat
--    callable through PostgREST by PUBLIC/anon/authenticated (harmless
--    today because trigger functions return `trigger`, but wrong).
-- 2. admin_notify_owner_decision() did not verify the application was
--    actually decided as claimed — a caller could fabricate a
--    notification + misleading audit entry. Now the stored status
--    must match the claimed decision.
-- 3. Report status changes and amenity CRUD bypassed admin_logs.
--    Audit triggers now record them server-side (admin actors only).
-- 4. Re-asserts that authenticated clients have NO insert/delete on
--    notifications and NO insert/update/delete on admin_logs
--    (defense in depth if policies.sql ran before schema grants).

-- =========================================================
-- 1. REVOKE EXECUTE on trigger/helper functions
-- =========================================================

revoke execute on function public.notifications_set_category() from public, anon, authenticated;
revoke execute on function public.on_reservation_created() from public, anon, authenticated;
revoke execute on function public.on_reservation_status_changed() from public, anon, authenticated;
revoke execute on function public.on_owner_application_created() from public, anon, authenticated;
revoke execute on function public.on_listing_created() from public, anon, authenticated;
revoke execute on function public.on_listing_reported() from public, anon, authenticated;
revoke execute on function public.on_listing_availability_changed() from public, anon, authenticated;
revoke execute on function public.notify_all_admins(text, text, text, text, uuid, text) from public, anon, authenticated;

-- =========================================================
-- 2. admin_notify_owner_decision: decision must match stored status
-- =========================================================

create or replace function public.admin_notify_owner_decision(
    p_application_id uuid,
    p_decision text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_applicant uuid;
    v_status text;
begin
    if not public.is_admin() then
        raise exception 'Only administrators can notify applicants.';
    end if;
    if p_decision not in ('approved', 'rejected') then
        raise exception 'Invalid decision: %.', p_decision;
    end if;

    select user_id, status
    into v_applicant, v_status
    from public.owner_applications
    where id = p_application_id
    for share;

    if not found then
        raise exception 'Application not found.';
    end if;
    if v_status is distinct from p_decision then
        raise exception 'Application status is %, not % — decision not recorded.', v_status, p_decision;
    end if;

    if p_decision = 'approved' then
        insert into public.notifications (recipient_id, title, body, notification_type, related_id, dedupe_key)
        values (
            v_applicant,
            'Owner application approved',
            'Congratulations — your boarding house owner application was approved. You now have owner access. Sign in to open your Owner Workspace.',
            'owner_application_approved',
            p_application_id,
            'owner-decision:' || p_application_id::text || ':approved'
        )
        on conflict (dedupe_key) do nothing;
    else
        insert into public.notifications (recipient_id, title, body, notification_type, related_id, dedupe_key)
        values (
            v_applicant,
            'Owner application update',
            'Your boarding house owner application was not approved this time. You can review the reason in your account dashboard and resubmit.',
            'owner_application_rejected',
            p_application_id,
            'owner-decision:' || p_application_id::text || ':rejected'
        )
        on conflict (dedupe_key) do nothing;
    end if;

    insert into public.admin_logs (admin_id, action, target_type, target_id, details)
    values (
        auth.uid(),
        'owner_application_' || p_decision,
        'owner_application',
        p_application_id,
        jsonb_build_object('applicant_id', v_applicant, 'application_status', v_status)
    );
end;
$$;

revoke all on function public.admin_notify_owner_decision(uuid, text) from public;
grant execute on function public.admin_notify_owner_decision(uuid, text) to authenticated;

-- =========================================================
-- 3a. AUDIT: report status changes by admins
-- =========================================================

create or replace function public.audit_report_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if NEW.report_status is distinct from OLD.report_status and public.is_admin() then
        insert into public.admin_logs (admin_id, action, target_type, target_id, details)
        values (
            auth.uid(),
            'report_' || NEW.report_status::text,
            'report',
            NEW.id,
            jsonb_build_object(
                'from_status', OLD.report_status::text,
                'to_status', NEW.report_status::text,
                'target_type', NEW.target_type,
                'report_target_id', NEW.target_id
            )
        );
    end if;
    return NEW;
end;
$$;

drop trigger if exists reports_audit_status on public.reports;
create trigger reports_audit_status
after update of report_status on public.reports
for each row execute function public.audit_report_status_change();

-- =========================================================
-- 3b. AUDIT: amenity lookup changes by admins
-- =========================================================

create or replace function public.audit_amenity_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.is_admin() then
        return coalesce(NEW, OLD);
    end if;
    if TG_OP = 'INSERT' then
        insert into public.admin_logs (admin_id, action, target_type, target_id, details)
        values (auth.uid(), 'amenity_created', 'amenity', NEW.id,
                jsonb_build_object('amenity_name', NEW.amenity_name));
        return NEW;
    elsif TG_OP = 'DELETE' then
        insert into public.admin_logs (admin_id, action, target_type, target_id, details)
        values (auth.uid(), 'amenity_deleted', 'amenity', OLD.id,
                jsonb_build_object('amenity_name', OLD.amenity_name));
        return OLD;
    end if;
    return coalesce(NEW, OLD);
end;
$$;

drop trigger if exists amenities_audit_change on public.amenities;
create trigger amenities_audit_change
after insert or delete on public.amenities
for each row execute function public.audit_amenity_change();

revoke execute on function public.audit_report_status_change() from public, anon, authenticated;
revoke execute on function public.audit_amenity_change() from public, anon, authenticated;

-- =========================================================
-- 4. CLIENT WRITE PRIVILEGES: notifications + admin_logs
-- =========================================================

revoke insert, delete on public.notifications from anon, authenticated;
revoke insert, update, delete on public.admin_logs from anon, authenticated;

-- =========================================================
-- 5. admin_manage_listing: corrected house_name column
--    (earlier migration versions selected a non-existent `name`
--    column, which made every listing action fail at runtime and
--    would have broken listing inserts via notify triggers)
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
-- 6. Notification trigger functions: corrected house_name
--    (redefine in case the earlier broken versions were applied)
-- =========================================================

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

revoke execute on function public.on_listing_created() from public, anon, authenticated;
revoke execute on function public.on_listing_reported() from public, anon, authenticated;
revoke execute on function public.on_listing_availability_changed() from public, anon, authenticated;
