-- =========================================================
-- DOrSU STAYFINDER - DATABASE FUNCTIONS AND TRIGGERS
--
-- This file installs/replaces the core functions, triggers,
-- and dashboard view. It does NOT recreate tables or RLS
-- policies. It is designed for the existing StayFinder schema.
--
-- Review before running against any other database.
-- =========================================================


-- =========================================================
-- 1. AUTH SIGNUP
-- Public signups always create renter accounts.
-- User metadata cannot assign owner or admin roles.
-- =========================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_name text;
BEGIN
    v_name := pg_catalog.btrim(
        COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')
    );

    IF pg_catalog.length(v_name) < 2
       OR pg_catalog.length(v_name) > 120 THEN
        v_name := 'New User';
    END IF;

    INSERT INTO public.profiles (
        id,
        full_name,
        email,
        phone,
        role
    )
    VALUES (
        NEW.id,
        v_name,
        NEW.email,
        NEW.raw_user_meta_data ->> 'phone',
        'renter'::public.app_role
    );

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();


-- =========================================================
-- 2. UPDATED_AT TRIGGER
-- Keeps updated_at current on supported application tables.
-- =========================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'profiles',
        'boarding_houses',
        'rooms',
        'reservations',
        'reviews',
        'reports',
        'tenant_occupancies',
        'system_settings'
    ]
    LOOP
        EXECUTE pg_catalog.format(
            'DROP TRIGGER IF EXISTS set_updated_at ON public.%I',
            t
        );

        EXECUTE pg_catalog.format(
            'CREATE TRIGGER set_updated_at
             BEFORE UPDATE ON public.%I
             FOR EACH ROW
             EXECUTE FUNCTION public.set_updated_at()',
            t
        );
    END LOOP;
END;
$$;


-- =========================================================
-- 3. REQUEST RESERVATION
-- Only active renter accounts can submit requests.
-- The room row is locked to reduce availability races.
-- =========================================================

CREATE OR REPLACE FUNCTION public.request_reservation(
    p_room_id uuid,
    p_quantity integer,
    p_move_in_date date,
    p_renter_message text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    r public.rooms;
    h public.boarding_houses;
    v_id uuid;
    v_available integer;
    v_role public.app_role;
    v_account_status text;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT p.role, p.account_status
    INTO v_role, v_account_status
    FROM public.profiles AS p
    WHERE p.id = auth.uid();

    IF NOT FOUND
       OR v_role IS DISTINCT FROM 'renter'::public.app_role
       OR v_account_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'An active renter account is required';
    END IF;

    IF p_room_id IS NULL
       OR p_quantity IS NULL
       OR p_quantity < 1
       OR p_quantity > 10
       OR p_move_in_date IS NULL
       OR p_move_in_date < CURRENT_DATE
       OR (
           p_renter_message IS NOT NULL
           AND pg_catalog.length(p_renter_message) > 1000
       ) THEN
        RAISE EXCEPTION 'Invalid room, quantity, move-in date, or message';
    END IF;

    SELECT rm.*
    INTO r
    FROM public.rooms AS rm
    WHERE rm.id = p_room_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Room option not found';
    END IF;

    SELECT bh.*
    INTO h
    FROM public.boarding_houses AS bh
    WHERE bh.id = r.house_id
      AND bh.listing_status = 'active'::public.listing_status;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing is not available';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles AS owner_profile
        WHERE owner_profile.id = h.owner_id
    ) THEN
        RAISE EXCEPTION 'Property owner profile not found';
    END IF;

    SELECT GREATEST(
        0,
        r.total_units
        - r.external_occupied_units
        - COALESCE((
            SELECT SUM(o.quantity)
            FROM public.tenant_occupancies AS o
            WHERE o.room_id = r.id
              AND o.is_active
              AND r.occupancy_tracking_mode = 'records'::public.occupancy_mode
        ), 0)
        - COALESCE((
            SELECT SUM(x.requested_quantity)
            FROM public.reservations AS x
            WHERE x.room_id = r.id
              AND x.status IN (
                  'approved'::public.reservation_status,
                  'awaiting_payment'::public.reservation_status,
                  'confirmed'::public.reservation_status
              )
              AND x.move_in_date >= CURRENT_DATE
        ), 0)
    )
    INTO v_available;

    IF p_quantity > v_available THEN
        RAISE EXCEPTION 'Not enough availability';
    END IF;

    INSERT INTO public.reservations (
        renter_id,
        room_id,
        reservation_mode,
        requested_quantity,
        move_in_date,
        price_per_unit,
        pricing_type_snapshot,
        renter_message,
        status,
        payment_status,
        renter_name_snapshot,
        renter_email_snapshot,
        house_name_snapshot,
        room_name_snapshot,
        owner_name_snapshot
    )
    SELECT
        auth.uid(),
        r.id,
        'room_type',
        p_quantity,
        p_move_in_date,
        r.price,
        r.pricing_type,
        p_renter_message,
        'pending'::public.reservation_status,
        'not_configured'::public.payment_status,
        renter_profile.full_name,
        renter_profile.email,
        h.house_name,
        r.room_name,
        owner_profile.full_name
    FROM public.profiles AS renter_profile
    JOIN public.profiles AS owner_profile
      ON owner_profile.id = h.owner_id
    WHERE renter_profile.id = auth.uid()
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
        RAISE EXCEPTION 'Unable to create reservation';
    END IF;

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_reservation(uuid, integer, date, text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.request_reservation(uuid, integer, date, text)
TO authenticated;


-- =========================================================
-- 4. OWNER / ADMIN RESERVATION DECISION
-- Both owners and administrators must have active accounts.
-- Authorization, availability, and payment deadline are
-- checked on the server, not trusted from the browser.
-- =========================================================

CREATE OR REPLACE FUNCTION public.owner_decide_reservation(
    p_reservation_id uuid,
    p_approve boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    x public.reservations;
    r public.rooms;
    h public.boarding_houses;
    lim jsonb;
    min_h integer;
    max_h integer;
    v_available integer;
    v_role public.app_role;
    v_account_status text;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF p_reservation_id IS NULL OR p_approve IS NULL THEN
        RAISE EXCEPTION 'Invalid reservation decision';
    END IF;

    SELECT res.*
    INTO x
    FROM public.reservations AS res
    WHERE res.id = p_reservation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation not found';
    END IF;

    IF x.room_id IS NULL THEN
        RAISE EXCEPTION 'Reservation has no room assigned';
    END IF;

    SELECT rm.*
    INTO r
    FROM public.rooms AS rm
    WHERE rm.id = x.room_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Room not found';
    END IF;

    SELECT bh.*
    INTO h
    FROM public.boarding_houses AS bh
    WHERE bh.id = r.house_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Boarding house not found';
    END IF;

    -- Check account status for both administrators and owners.
    SELECT p.role, p.account_status
    INTO v_role, v_account_status
    FROM public.profiles AS p
    WHERE p.id = auth.uid();

    IF NOT FOUND
       OR v_account_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'An active account is required';
    END IF;

    -- Only an administrator or this property's owner can decide.
    IF v_role IS DISTINCT FROM 'admin'::public.app_role
       AND (
           v_role IS DISTINCT FROM 'owner'::public.app_role
           OR h.owner_id IS DISTINCT FROM auth.uid()
       ) THEN
        RAISE EXCEPTION 'Not authorized to decide this reservation';
    END IF;

    IF x.status IS DISTINCT FROM 'pending'::public.reservation_status THEN
        RAISE EXCEPTION 'Only pending requests can be decided';
    END IF;

    -- Rejection does not require availability validation.
    IF NOT p_approve THEN
        UPDATE public.reservations
        SET status = 'rejected'::public.reservation_status
        WHERE id = x.id;

        INSERT INTO public.notifications (
            recipient_id,
            title,
            body,
            notification_type,
            related_id,
            dedupe_key
        )
        VALUES (
            x.renter_id,
            'Reservation not approved',
            'Your reservation request was not approved. You can review other available properties or contact the property owner.',
            'reservation_rejected',
            x.id,
            'rejected:' || x.id::text
        )
        ON CONFLICT (dedupe_key) DO NOTHING;

        IF v_role = 'admin'::public.app_role THEN
            INSERT INTO public.admin_logs (
                admin_id,
                action,
                target_type,
                target_id,
                details
            )
            VALUES (
                auth.uid(),
                'reservation_rejected',
                'reservation',
                x.id,
                pg_catalog.jsonb_build_object(
                    'property_id', h.id,
                    'owner_id', h.owner_id,
                    'renter_id', x.renter_id
                )
            );
        END IF;

        RETURN;
    END IF;

    IF x.move_in_date < CURRENT_DATE THEN
        RAISE EXCEPTION 'The reservation move-in date has passed';
    END IF;

    IF h.listing_status IS DISTINCT FROM 'active'::public.listing_status THEN
        RAISE EXCEPTION 'This property is no longer active';
    END IF;

    -- Recalculate availability while the room is locked.
    SELECT GREATEST(
        0,
        r.total_units
        - r.external_occupied_units
        - COALESCE((
            SELECT SUM(o.quantity)
            FROM public.tenant_occupancies AS o
            WHERE o.room_id = r.id
              AND o.is_active
              AND r.occupancy_tracking_mode = 'records'::public.occupancy_mode
        ), 0)
        - COALESCE((
            SELECT SUM(z.requested_quantity)
            FROM public.reservations AS z
            WHERE z.room_id = r.id
              AND z.status IN (
                  'approved'::public.reservation_status,
                  'awaiting_payment'::public.reservation_status,
                  'confirmed'::public.reservation_status
              )
              AND z.id <> x.id
              AND z.move_in_date >= CURRENT_DATE
        ), 0)
    )
    INTO v_available;

    IF x.requested_quantity > v_available THEN
        RAISE EXCEPTION 'Availability changed; request cannot be approved';
    END IF;

    -- Load system payment deadline limits.
    SELECT s.setting_value
    INTO lim
    FROM public.system_settings AS s
    WHERE s.setting_key = 'payment_deadline_limits';

    min_h := COALESCE((lim ->> 'minimum_hours')::integer, 1);
    max_h := COALESCE((lim ->> 'maximum_hours')::integer, 168);

    IF min_h < 1 OR max_h > 168 OR min_h > max_h THEN
        RAISE EXCEPTION 'Invalid system payment deadline configuration';
    END IF;

    IF h.payment_deadline_hours IS NULL
       OR h.payment_deadline_hours < min_h
       OR h.payment_deadline_hours > max_h THEN
        RAISE EXCEPTION 'Property payment deadline is outside allowed limits';
    END IF;

    UPDATE public.reservations
    SET
        status = 'awaiting_payment'::public.reservation_status,
        payment_status = 'pending'::public.payment_status,
        approved_at = pg_catalog.now(),
        payment_deadline = pg_catalog.now()
            + pg_catalog.make_interval(hours => h.payment_deadline_hours)
    WHERE id = x.id;

    INSERT INTO public.notifications (
        recipient_id,
        title,
        body,
        notification_type,
        related_id,
        dedupe_key
    )
    VALUES (
        x.renter_id,
        'Reservation approved',
        'Your reservation was approved. Complete payment before the deadline.',
        'reservation_approved',
        x.id,
        'approved:' || x.id::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    IF v_role = 'admin'::public.app_role THEN
        INSERT INTO public.admin_logs (
            admin_id,
            action,
            target_type,
            target_id,
            details
        )
        VALUES (
            auth.uid(),
            'reservation_approved',
            'reservation',
            x.id,
            pg_catalog.jsonb_build_object(
                'property_id', h.id,
                'owner_id', h.owner_id,
                'renter_id', x.renter_id,
                'payment_deadline', (
                    SELECT res.payment_deadline
                    FROM public.reservations AS res
                    WHERE res.id = x.id
                )
            )
        );
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.owner_decide_reservation(uuid, boolean)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.owner_decide_reservation(uuid, boolean)
TO authenticated;


-- =========================================================
-- 5. EXPIRE UNPAID RESERVATIONS
-- Restricted to a trusted scheduler/database role.
-- Do not grant execution to ordinary application users.
-- This function is NOT scheduled by this file. Configure a trusted
-- Supabase Cron job or another server-side scheduler separately.
-- =========================================================

CREATE OR REPLACE FUNCTION public.expire_unpaid_reservations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    n integer;
BEGIN
    UPDATE public.reservations
    SET status = 'expired'::public.reservation_status
    WHERE status = 'awaiting_payment'::public.reservation_status
      AND payment_status = 'pending'::public.payment_status
      AND payment_deadline IS NOT NULL
      AND payment_deadline <= pg_catalog.now();

    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_unpaid_reservations()
FROM PUBLIC, anon, authenticated;


-- =========================================================
-- 6. DASHBOARD SUMMARY VIEW
-- SECURITY INVOKER ensures underlying table permissions
-- and RLS policies are evaluated for the calling user.
-- =========================================================

CREATE OR REPLACE VIEW public.dashboard_summary
WITH (security_invoker = true)
AS
SELECT
    (
        SELECT COUNT(*)
        FROM public.boarding_houses
        WHERE listing_status = 'active'::public.listing_status
    ) AS active_listings,
    (
        SELECT COUNT(*)
        FROM public.reservations
        WHERE status = 'pending'::public.reservation_status
    ) AS pending_reservations,
    (
        SELECT COUNT(*)
        FROM public.reports
        WHERE report_status = 'open'::public.report_status
    ) AS open_reports;

REVOKE ALL ON public.dashboard_summary FROM PUBLIC, anon;
GRANT SELECT ON public.dashboard_summary TO authenticated;

-- =========================================================
-- END OF FUNCTIONS.SQL
-- =========================================================
