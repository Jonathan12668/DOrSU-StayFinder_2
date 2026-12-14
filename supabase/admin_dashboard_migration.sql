-- DOrSU StayFinder — Admin Dashboard server-side enforcement
-- Run in the Supabase SQL Editor.
--
-- The browser can never set profiles.role / profiles.account_status
-- directly: column UPDATE grants to `authenticated` cover only
-- full_name/phone (+preferences). These SECURITY DEFINER RPCs re-check
-- public.is_admin() on the server, refuse self-suspension/self-demotion,
-- audit every action into admin_logs, and are the ONLY path for those
-- changes. Listing lifecycle actions and owner-decision notifications
-- follow the same pattern (direct admin_logs/notification inserts are
-- revoked from clients).

-- =========================================================
-- 1. USER STATUS / ROLE (admin-only, never self)
-- =========================================================

create or replace function public.admin_set_user_status(p_user_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.is_admin() then
        raise exception 'Only administrators can change account status.';
    end if;
    if auth.uid() = p_user_id then
        raise exception 'You cannot suspend your own account.';
    end if;
    if p_status not in ('active', 'suspended') then
        raise exception 'Invalid account status: %.', p_status;
    end if;

    update public.profiles
    set account_status = p_status,
        updated_at = now()
    where id = p_user_id;

    if not found then
        raise exception 'User not found.';
    end if;

    insert into public.admin_logs (admin_id, action, target_type, target_id, details)
    values (
        auth.uid(),
        'user_status_' || p_status,
        'user',
        p_user_id,
        jsonb_build_object('status', p_status)
    );
end;
$$;

create or replace function public.admin_set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.is_admin() then
        raise exception 'Only administrators can change roles.';
    end if;
    if auth.uid() = p_user_id then
        raise exception 'You cannot change your own role.';
    end if;
    if p_role not in ('renter', 'owner', 'admin') then
        raise exception 'Invalid role: %.', p_role;
    end if;

    update public.profiles
    set role = p_role::public.app_role,
        updated_at = now()
    where id = p_user_id;

    if not found then
        raise exception 'User not found.';
    end if;

    insert into public.admin_logs (admin_id, action, target_type, target_id, details)
    values (
        auth.uid(),
        'user_role_changed',
        'user',
        p_user_id,
        jsonb_build_object('role', p_role)
    );
end;
$$;

-- =========================================================
-- 2. LISTING LIFECYCLE (verify / publish / unpublish / flag / delete)
-- =========================================================

create or replace function public.admin_manage_listing(p_house_id uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_name text;
begin
    if not public.is_admin() then
        raise exception 'Only administrators can manage listings.';
    end if;
    if p_action not in ('verify', 'unpublish', 'republish', 'flag', 'delete') then
        raise exception 'Unknown listing action: %.', p_action;
    end if;

    select house_name into v_name
    from public.boarding_houses
    where id = p_house_id;

    if not found then
        raise exception 'Listing not found.';
    end if;

    if p_action = 'verify' then
        update public.boarding_houses
        set location_verified = true, updated_at = now()
        where id = p_house_id;
    elsif p_action = 'unpublish' then
        update public.boarding_houses
        set listing_status = 'hidden', updated_at = now()
        where id = p_house_id;
    elsif p_action = 'republish' then
        update public.boarding_houses
        set listing_status = 'active', updated_at = now()
        where id = p_house_id;
    elsif p_action = 'flag' then
        update public.boarding_houses
        set listing_status = 'suspended', updated_at = now()
        where id = p_house_id;
    else
        delete from public.boarding_houses
        where id = p_house_id;
    end if;

    insert into public.admin_logs (admin_id, action, target_type, target_id, details)
    values (
        auth.uid(),
        'listing_' || p_action,
        'listing',
        p_house_id,
        jsonb_build_object('name', v_name, 'action', p_action)
    );
end;
$$;

-- =========================================================
-- 3. OWNER-APPLICATION DECISION: notify applicant + audit
--    (call AFTER the existing review_owner_application RPC succeeds)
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

    select applicant_id, status
    into v_applicant, v_status
    from public.owner_applications
    where id = p_application_id;

    if not found then
        raise exception 'Application not found.';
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

-- =========================================================
-- 4. AMENITY LOOKUP WRITES (admins only; read stays public)
-- =========================================================

drop policy if exists "amenities admin write" on public.amenities;
create policy "amenities admin write"
on public.amenities
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- =========================================================
-- 5. GRANTS — authenticated only; anon/public get nothing.
--    RLS + is_admin() inside each definer function is the enforcement.
-- =========================================================

revoke all on function public.admin_set_user_status(uuid, text) from public;
revoke all on function public.admin_set_user_role(uuid, text) from public;
revoke all on function public.admin_manage_listing(uuid, text) from public;
revoke all on function public.admin_notify_owner_decision(uuid, text) from public;

grant execute on function public.admin_set_user_status(uuid, text) to authenticated;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;
grant execute on function public.admin_manage_listing(uuid, text) to authenticated;
grant execute on function public.admin_notify_owner_decision(uuid, text) to authenticated;
