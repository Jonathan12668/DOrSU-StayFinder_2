--
-- PostgreSQL database dump
--

\restrict GiIIGDaym2KGadnmuE3ICa4O5c0AUJlQlYQgbjylB7R8OtcsU32yfY9qX5E0qlL

-- Dumped from database version 17.12
-- Dumped by pg_dump version 19.0

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: app_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.app_role AS ENUM (
    'renter',
    'owner',
    'admin'
);


--
-- Name: listing_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.listing_status AS ENUM (
    'active',
    'hidden',
    'inactive',
    'suspended',
    'archived'
);


--
-- Name: occupancy_mode; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.occupancy_mode AS ENUM (
    'manual',
    'records'
);


--
-- Name: payment_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.payment_status AS ENUM (
    'not_configured',
    'pending',
    'paid',
    'failed',
    'refunded'
);


--
-- Name: pricing_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.pricing_type AS ENUM (
    'bed_spacer',
    'per_room',
    'per_head'
);


--
-- Name: report_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.report_status AS ENUM (
    'open',
    'investigating',
    'resolved',
    'dismissed'
);


--
-- Name: reservation_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.reservation_status AS ENUM (
    'pending',
    'approved',
    'awaiting_payment',
    'confirmed',
    'rejected',
    'expired',
    'cancelled',
    'completed',
    'refunded'
);


--
-- Name: current_app_role(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_app_role() RETURNS public.app_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT p.role
    FROM public.profiles AS p
    WHERE p.id = auth.uid()
    LIMIT 1;
$$;


--
-- Name: expire_unpaid_reservations(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.expire_unpaid_reservations() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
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


--
-- Name: handle_new_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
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


--
-- Name: is_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT COALESCE(
        public.current_app_role() = 'admin'::public.app_role,
        false
    );
$$;


--
-- Name: owner_decide_reservation(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.owner_decide_reservation(p_reservation_id uuid, p_approve boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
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


--
-- Name: request_reservation(uuid, integer, date, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.request_reservation(p_room_id uuid, p_quantity integer, p_move_in_date date, p_renter_message text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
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


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: owner_applications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.owner_applications (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    applicant_full_name text NOT NULL,
    applicant_email text NOT NULL,
    applicant_phone text NOT NULL,
    applicant_relationship text NOT NULL,
    property_name text NOT NULL,
    property_address text NOT NULL,
    property_description text NOT NULL,
    property_contact text NOT NULL,
    number_of_rooms integer NOT NULL,
    declaration_information_accurate boolean NOT NULL,
    declaration_documents_authentic boolean NOT NULL,
    declaration_authorized_to_manage boolean NOT NULL,
    declaration_owner_responsibilities boolean NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    submission_version integer DEFAULT 1 NOT NULL,
    rejection_reason text,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT owner_applications_applicant_relationship_check CHECK ((applicant_relationship = ANY (ARRAY['property_owner'::text, 'property_manager'::text]))),
    CONSTRAINT owner_applications_declaration_authorized_to_manage_check CHECK (declaration_authorized_to_manage),
    CONSTRAINT owner_applications_declaration_documents_authentic_check CHECK (declaration_documents_authentic),
    CONSTRAINT owner_applications_declaration_information_accurate_check CHECK (declaration_information_accurate),
    CONSTRAINT owner_applications_declaration_owner_responsibilities_check CHECK (declaration_owner_responsibilities),
    CONSTRAINT owner_applications_number_of_rooms_check CHECK (((number_of_rooms >= 1) AND (number_of_rooms <= 500))),
    CONSTRAINT owner_applications_review_state CHECK ((((status = 'pending'::text) AND (rejection_reason IS NULL) AND (reviewed_by IS NULL) AND (reviewed_at IS NULL)) OR ((status = 'approved'::text) AND (rejection_reason IS NULL) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL)) OR ((status = 'rejected'::text) AND (rejection_reason IS NOT NULL) AND (length(TRIM(BOTH FROM rejection_reason)) > 0) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL)))),
    CONSTRAINT owner_applications_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT owner_applications_submission_version_check CHECK ((submission_version > 0))
);


--
-- Name: review_owner_application(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.review_owner_application(p_application_id uuid, p_decision text, p_rejection_reason text DEFAULT NULL::text) RETURNS public.owner_applications
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_application public.owner_applications;
  v_profile_role public.app_role;
  v_applicant_account_status text;
  v_reviewer_role public.app_role;
  v_reviewer_account_status text;
  v_reason text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;

  select role, account_status
    into v_reviewer_role, v_reviewer_account_status
  from public.profiles
  where id = auth.uid();

  if not found
     or v_reviewer_role is distinct from 'admin'::public.app_role
     or v_reviewer_account_status is distinct from 'active' then
    raise exception 'An active administrator account is required';
  end if;

  if p_decision is distinct from 'approved' and p_decision is distinct from 'rejected' then
    raise exception 'Decision must be approved or rejected';
  end if;
  v_reason := case
    when p_decision = 'rejected' then nullif(trim(coalesce(p_rejection_reason, '')), '')
    else null
  end;
  if p_decision = 'rejected' and v_reason is null then
    raise exception 'A rejection reason is required';
  end if;
  if p_decision = 'rejected' and length(v_reason) > 2000 then
    raise exception 'Rejection reason must be 2000 characters or fewer';
  end if;

  select * into v_application
  from public.owner_applications
  where id = p_application_id
  for update;
  if not found then
    raise exception 'Owner application not found';
  end if;
  if v_application.user_id = auth.uid() then
    raise exception 'Administrators cannot review their own applications';
  end if;
  if v_application.status <> 'pending' then
    raise exception 'Only pending applications can be reviewed';
  end if;

  if p_decision = 'approved' then
    select role, account_status
      into v_profile_role, v_applicant_account_status
    from public.profiles
    where id = v_application.user_id
    for update;
    if v_profile_role is distinct from 'renter'::public.app_role then
      raise exception 'Applicant no longer has an eligible student account';
    end if;
    if v_applicant_account_status is distinct from 'active' then
      raise exception 'Applicant account must be active to approve owner application';
    end if;
    update public.profiles
    set role = 'owner', updated_at = now()
    where id = v_application.user_id;
  end if;

  update public.owner_applications
  set status = p_decision,
      rejection_reason = case when p_decision = 'rejected' then v_reason else null end,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      updated_at = now()
  where id = v_application.id
  returning * into v_application;

  insert into public.owner_application_reviews (
    application_id, submission_version, decision, rejection_reason, reviewed_by
  ) values (
    v_application.id, v_application.submission_version, p_decision, v_reason, auth.uid()
  );

  return v_application;
end;
$$;


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
END;
$$;


--
-- Name: submit_owner_application(uuid, text, text, text, text, text, text, integer, boolean, boolean, boolean, boolean, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.submit_owner_application(p_application_id uuid, p_applicant_phone text, p_applicant_relationship text, p_property_name text, p_property_address text, p_property_description text, p_property_contact text, p_number_of_rooms integer, p_declaration_information_accurate boolean, p_declaration_documents_authentic boolean, p_declaration_authorized_to_manage boolean, p_declaration_owner_responsibilities boolean, p_documents jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_full_name text;
  v_email text;
  v_profile_phone text;
  v_role public.app_role;
  v_account_status text;
  v_phone text;
  v_application public.owner_applications;
  v_has_application boolean;
  v_submission_version integer;
  v_document_count integer;
  v_identity_count integer;
  v_ownership_count integer;
  v_authorization_count integer;
  v_photo_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required to apply';
  end if;
  if public.current_app_role() is distinct from 'renter'::public.app_role then
    raise exception 'Only student accounts can submit an owner application';
  end if;
  if p_application_id is null then
    raise exception 'Application ID is required';
  end if;

  select full_name, phone, role, account_status
    into v_full_name, v_profile_phone, v_role, v_account_status
  from public.profiles
  where id = auth.uid();
  if not found or v_role <> 'renter'::public.app_role then
    raise exception 'A valid student profile is required';
  end if;
  if v_account_status is distinct from 'active' then
    raise exception 'Only active accounts can submit an owner application';
  end if;

  select email into v_email
  from auth.users
  where id = auth.uid();
  if v_email is null then
    raise exception 'A valid authenticated email address is required';
  end if;

  v_phone := coalesce(nullif(trim(p_applicant_phone), ''), nullif(trim(v_profile_phone), ''));
  if v_phone is null or length(v_phone) > 30 then
    raise exception 'A valid contact number is required';
  end if;
  if p_applicant_relationship is null
     or p_applicant_relationship not in ('property_owner','property_manager') then
    raise exception 'Applicant relationship is invalid';
  end if;
  if length(trim(coalesce(p_property_name, ''))) not between 2 and 160 then
    raise exception 'Boarding house name must be between 2 and 160 characters';
  end if;
  if length(trim(coalesce(p_property_address, ''))) not between 5 and 500 then
    raise exception 'A complete property address is required';
  end if;
  if length(trim(coalesce(p_property_description, ''))) not between 10 and 5000 then
    raise exception 'Property description must be between 10 and 5000 characters';
  end if;
  if length(trim(coalesce(p_property_contact, ''))) not between 1 and 30 then
    raise exception 'A valid property contact number is required';
  end if;
  if p_number_of_rooms is null or p_number_of_rooms not between 1 and 500 then
    raise exception 'Number of rooms must be between 1 and 500';
  end if;
  if p_declaration_information_accurate is not true
    or p_declaration_documents_authentic is not true
    or p_declaration_authorized_to_manage is not true
    or p_declaration_owner_responsibilities is not true then
    raise exception 'All declarations must be confirmed';
  end if;
  if jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'Verification documents are required';
  end if;

  v_document_count := jsonb_array_length(p_documents);
  select
    count(*) filter (where x.document_type = 'identity_document'),
    count(*) filter (where x.document_type = 'ownership_proof'),
    count(*) filter (where x.document_type = 'authorization_proof'),
    count(*) filter (where x.document_type = 'property_photo')
  into v_identity_count, v_ownership_count, v_authorization_count, v_photo_count
  from jsonb_to_recordset(p_documents) as x(
    document_type text,
    storage_path text,
    file_name text,
    mime_type text,
    file_size_bytes bigint
  );

  if v_document_count not between 3 and 9
    or v_identity_count <> 1
    or v_ownership_count <> 1
    or v_photo_count not between 1 and 5
    or (p_applicant_relationship = 'property_manager' and v_authorization_count <> 1)
    or (p_applicant_relationship = 'property_owner' and v_authorization_count <> 0) then
    raise exception 'Required verification documents are missing or duplicated';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_documents) as x(
      document_type text,
      storage_path text,
      file_name text,
      mime_type text,
      file_size_bytes bigint
    )
    where x.document_type not in (
        'identity_document','ownership_proof','authorization_proof','property_photo'
      )
      or x.file_name is null
      or length(trim(x.file_name)) not between 1 and 200
      or x.file_size_bytes not between 1 and 10485760
      or (
        x.document_type = 'property_photo'
        and x.mime_type not in ('image/jpeg','image/png','image/webp')
      )
      or (
        x.document_type <> 'property_photo'
        and x.mime_type not in ('application/pdf','image/jpeg','image/png')
      )
      or x.storage_path !~ (
        '^' || auth.uid()::text || '/' || p_application_id::text || '/[A-Za-z0-9._-]+$'
      )
  ) then
    raise exception 'One or more uploaded documents have invalid metadata or paths';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_documents) as x(
      document_type text,
      storage_path text,
      file_name text,
      mime_type text,
      file_size_bytes bigint
    )
    where not exists (
      select 1
      from storage.objects o
      where o.bucket_id = 'owner-application-documents'
        and o.name = x.storage_path
    )
  ) then
    raise exception 'Uploaded documents could not be verified in private storage';
  end if;

  select * into v_application
  from public.owner_applications
  where user_id = auth.uid()
  for update;
  v_has_application := found;

  if v_has_application then
    if v_application.id <> p_application_id or v_application.status <> 'rejected' then
      raise exception 'An application is already pending or has already been approved';
    end if;
    v_submission_version := v_application.submission_version + 1;
    update public.owner_applications
    set applicant_full_name = v_full_name,
        applicant_email = v_email,
        applicant_phone = v_phone,
        applicant_relationship = p_applicant_relationship,
        property_name = trim(p_property_name),
        property_address = trim(p_property_address),
        property_description = trim(p_property_description),
        property_contact = trim(p_property_contact),
        number_of_rooms = p_number_of_rooms,
        declaration_information_accurate = true,
        declaration_documents_authentic = true,
        declaration_authorized_to_manage = true,
        declaration_owner_responsibilities = true,
        status = 'pending',
        submission_version = v_submission_version,
        rejection_reason = null,
        reviewed_by = null,
        reviewed_at = null,
        updated_at = now()
    where id = v_application.id;
  else
    v_submission_version := 1;
    insert into public.owner_applications (
      id, user_id, applicant_full_name, applicant_email, applicant_phone,
      applicant_relationship, property_name, property_address, property_description,
      property_contact, number_of_rooms, declaration_information_accurate,
      declaration_documents_authentic, declaration_authorized_to_manage,
      declaration_owner_responsibilities, status, submission_version
    ) values (
      p_application_id, auth.uid(), v_full_name, v_email, v_phone,
      p_applicant_relationship, trim(p_property_name), trim(p_property_address),
      trim(p_property_description), trim(p_property_contact), p_number_of_rooms,
      true, true, true, true, 'pending', v_submission_version
    )
    returning * into v_application;
  end if;

  insert into public.owner_application_documents (
    application_id, submission_version, document_type, storage_path,
    file_name, mime_type, file_size_bytes
  )
  select
    v_application.id,
    v_submission_version,
    x.document_type,
    x.storage_path,
    trim(x.file_name),
    x.mime_type,
    x.file_size_bytes
  from jsonb_to_recordset(p_documents) as x(
    document_type text,
    storage_path text,
    file_name text,
    mime_type text,
    file_size_bytes bigint
  );

  return v_application.id;
end;
$_$;


--
-- Name: test_stayfinder(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.test_stayfinder() RETURNS text
    LANGUAGE sql
    AS $$
    SELECT 'StayFinder SQL execution works';
$$;


--
-- Name: admin_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    admin_id uuid,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id uuid,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: amenities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amenities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    amenity_name text NOT NULL
);


--
-- Name: boarding_houses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.boarding_houses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    house_name text NOT NULL,
    description text,
    address text NOT NULL,
    barangay text,
    latitude numeric(10,7),
    longitude numeric(10,7),
    contact_number text,
    gender_policy text DEFAULT 'coed'::text NOT NULL,
    cover_image text,
    listing_status public.listing_status DEFAULT 'active'::public.listing_status NOT NULL,
    location_verified boolean DEFAULT false NOT NULL,
    last_verified_at timestamp with time zone,
    payment_deadline_hours integer DEFAULT 24 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT boarding_houses_gender_policy_check CHECK ((gender_policy = ANY (ARRAY['male_only'::text, 'female_only'::text, 'coed'::text]))),
    CONSTRAINT boarding_houses_house_name_check CHECK (((length(TRIM(BOTH FROM house_name)) >= 2) AND (length(TRIM(BOTH FROM house_name)) <= 160))),
    CONSTRAINT boarding_houses_latitude_check CHECK (((latitude IS NULL) OR ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)))),
    CONSTRAINT boarding_houses_longitude_check CHECK (((longitude IS NULL) OR ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))),
    CONSTRAINT boarding_houses_payment_deadline_hours_check CHECK (((payment_deadline_hours >= 1) AND (payment_deadline_hours <= 168)))
);


--
-- Name: reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    reporter_id uuid,
    target_type text NOT NULL,
    target_id uuid NOT NULL,
    reason text NOT NULL,
    details character varying(1500),
    report_status public.report_status DEFAULT 'open'::public.report_status NOT NULL,
    admin_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reports_target_type_check CHECK ((target_type = ANY (ARRAY['listing'::text, 'review'::text, 'location'::text, 'account'::text, 'reservation'::text])))
);


--
-- Name: reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reservations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    renter_id uuid,
    room_id uuid,
    reservation_mode text DEFAULT 'room_type'::text NOT NULL,
    renter_name_snapshot text,
    renter_email_snapshot text,
    house_name_snapshot text,
    room_name_snapshot text,
    owner_name_snapshot text,
    requested_quantity integer DEFAULT 1 NOT NULL,
    move_in_date date NOT NULL,
    price_per_unit numeric(10,2) NOT NULL,
    pricing_type_snapshot public.pricing_type NOT NULL,
    deposit_amount numeric(10,2),
    renter_message text,
    status public.reservation_status DEFAULT 'pending'::public.reservation_status NOT NULL,
    payment_status public.payment_status DEFAULT 'not_configured'::public.payment_status NOT NULL,
    payment_deadline timestamp with time zone,
    approved_at timestamp with time zone,
    confirmed_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reservations_deposit_amount_check CHECK (((deposit_amount IS NULL) OR (deposit_amount >= (0)::numeric))),
    CONSTRAINT reservations_price_per_unit_check CHECK ((price_per_unit > (0)::numeric)),
    CONSTRAINT reservations_requested_quantity_check CHECK ((requested_quantity > 0)),
    CONSTRAINT reservations_reservation_mode_check CHECK ((reservation_mode = ANY (ARRAY['specific_room'::text, 'room_type'::text])))
);


--
-- Name: dashboard_summary; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.dashboard_summary WITH (security_invoker='true') AS
 SELECT ( SELECT count(*) AS count
           FROM public.boarding_houses
          WHERE (boarding_houses.listing_status = 'active'::public.listing_status)) AS active_listings,
    ( SELECT count(*) AS count
           FROM public.reservations
          WHERE (reservations.status = 'pending'::public.reservation_status)) AS pending_reservations,
    ( SELECT count(*) AS count
           FROM public.reports
          WHERE (reports.report_status = 'open'::public.report_status)) AS open_reports;


--
-- Name: favorites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.favorites (
    renter_id uuid NOT NULL,
    house_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: house_amenities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.house_amenities (
    house_id uuid NOT NULL,
    amenity_id uuid NOT NULL
);


--
-- Name: house_photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.house_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    house_id uuid NOT NULL,
    image_path text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    recipient_id uuid NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    notification_type text NOT NULL,
    related_id uuid,
    dedupe_key text,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: owner_application_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.owner_application_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    application_id uuid NOT NULL,
    submission_version integer NOT NULL,
    document_type text NOT NULL,
    storage_path text NOT NULL,
    file_name text NOT NULL,
    mime_type text NOT NULL,
    file_size_bytes bigint NOT NULL,
    uploaded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT owner_application_documents_document_type_check CHECK ((document_type = ANY (ARRAY['identity_document'::text, 'ownership_proof'::text, 'authorization_proof'::text, 'property_photo'::text]))),
    CONSTRAINT owner_application_documents_file_size_bytes_check CHECK (((file_size_bytes >= 1) AND (file_size_bytes <= 10485760))),
    CONSTRAINT owner_application_documents_submission_version_check CHECK ((submission_version > 0))
);


--
-- Name: owner_application_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.owner_application_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    application_id uuid NOT NULL,
    submission_version integer NOT NULL,
    decision text NOT NULL,
    rejection_reason text,
    reviewed_by uuid NOT NULL,
    reviewed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT owner_application_reviews_decision_check CHECK ((decision = ANY (ARRAY['approved'::text, 'rejected'::text]))),
    CONSTRAINT owner_application_reviews_reason CHECK ((((decision = 'approved'::text) AND (rejection_reason IS NULL)) OR ((decision = 'rejected'::text) AND (rejection_reason IS NOT NULL) AND (length(TRIM(BOTH FROM rejection_reason)) > 0)))),
    CONSTRAINT owner_application_reviews_submission_version_check CHECK ((submission_version > 0))
);


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    reservation_id uuid NOT NULL,
    amount numeric(10,2) NOT NULL,
    payment_method text,
    gateway_name text,
    gateway_reference text,
    payment_status public.payment_status DEFAULT 'pending'::public.payment_status NOT NULL,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payments_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    full_name text NOT NULL,
    email text NOT NULL,
    phone text,
    role public.app_role DEFAULT 'renter'::public.app_role NOT NULL,
    account_status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT profiles_account_status_check CHECK ((account_status = ANY (ARRAY['active'::text, 'suspended'::text]))),
    CONSTRAINT profiles_full_name_check CHECK (((length(TRIM(BOTH FROM full_name)) >= 2) AND (length(TRIM(BOTH FROM full_name)) <= 120)))
);


--
-- Name: reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    renter_id uuid,
    house_id uuid,
    reservation_id uuid,
    renter_name_snapshot text,
    house_name_snapshot text,
    rating smallint NOT NULL,
    comment character varying(1500),
    review_status text DEFAULT 'visible'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5))),
    CONSTRAINT reviews_review_status_check CHECK ((review_status = ANY (ARRAY['visible'::text, 'hidden'::text])))
);


--
-- Name: rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    house_id uuid NOT NULL,
    room_name text NOT NULL,
    pricing_type public.pricing_type NOT NULL,
    price numeric(10,2) NOT NULL,
    capacity integer DEFAULT 1 NOT NULL,
    total_units integer DEFAULT 1 NOT NULL,
    occupancy_tracking_mode public.occupancy_mode DEFAULT 'records'::public.occupancy_mode NOT NULL,
    external_occupied_units integer DEFAULT 0 NOT NULL,
    room_gender_policy text DEFAULT 'same_as_house'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT rooms_capacity_check CHECK ((capacity > 0)),
    CONSTRAINT rooms_check CHECK ((external_occupied_units <= total_units)),
    CONSTRAINT rooms_external_occupied_units_check CHECK ((external_occupied_units >= 0)),
    CONSTRAINT rooms_price_check CHECK ((price > (0)::numeric)),
    CONSTRAINT rooms_room_gender_policy_check CHECK ((room_gender_policy = ANY (ARRAY['male_only'::text, 'female_only'::text, 'coed'::text, 'same_as_house'::text]))),
    CONSTRAINT rooms_total_units_check CHECK ((total_units > 0))
);


--
-- Name: system_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_settings (
    setting_key text NOT NULL,
    setting_value jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tenant_occupancies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_occupancies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    quantity integer NOT NULL,
    note character varying(500),
    is_active boolean DEFAULT true NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tenant_occupancies_quantity_check CHECK ((quantity > 0))
);


--
-- Name: admin_logs admin_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_logs
    ADD CONSTRAINT admin_logs_pkey PRIMARY KEY (id);


--
-- Name: amenities amenities_amenity_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amenities
    ADD CONSTRAINT amenities_amenity_name_key UNIQUE (amenity_name);


--
-- Name: amenities amenities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amenities
    ADD CONSTRAINT amenities_pkey PRIMARY KEY (id);


--
-- Name: boarding_houses boarding_houses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.boarding_houses
    ADD CONSTRAINT boarding_houses_pkey PRIMARY KEY (id);


--
-- Name: favorites favorites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.favorites
    ADD CONSTRAINT favorites_pkey PRIMARY KEY (renter_id, house_id);


--
-- Name: house_amenities house_amenities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.house_amenities
    ADD CONSTRAINT house_amenities_pkey PRIMARY KEY (house_id, amenity_id);


--
-- Name: house_photos house_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.house_photos
    ADD CONSTRAINT house_photos_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_dedupe_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_dedupe_key_key UNIQUE (dedupe_key);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: owner_application_documents owner_application_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_application_documents
    ADD CONSTRAINT owner_application_documents_pkey PRIMARY KEY (id);


--
-- Name: owner_application_documents owner_application_documents_storage_path_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_application_documents
    ADD CONSTRAINT owner_application_documents_storage_path_key UNIQUE (storage_path);


--
-- Name: owner_application_reviews owner_application_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_application_reviews
    ADD CONSTRAINT owner_application_reviews_pkey PRIMARY KEY (id);


--
-- Name: owner_applications owner_applications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_applications
    ADD CONSTRAINT owner_applications_pkey PRIMARY KEY (id);


--
-- Name: owner_applications owner_applications_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_applications
    ADD CONSTRAINT owner_applications_user_id_key UNIQUE (user_id);


--
-- Name: payments payments_gateway_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_gateway_reference_key UNIQUE (gateway_reference);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_email_key UNIQUE (email);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: reports reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);


--
-- Name: reservations reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_pkey PRIMARY KEY (id);


--
-- Name: reviews reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_pkey PRIMARY KEY (id);


--
-- Name: reviews reviews_reservation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_reservation_id_key UNIQUE (reservation_id);


--
-- Name: rooms rooms_house_id_room_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_house_id_room_name_key UNIQUE (house_id, room_name);


--
-- Name: rooms rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_pkey PRIMARY KEY (id);


--
-- Name: system_settings system_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_settings
    ADD CONSTRAINT system_settings_pkey PRIMARY KEY (setting_key);


--
-- Name: tenant_occupancies tenant_occupancies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_occupancies
    ADD CONSTRAINT tenant_occupancies_pkey PRIMARY KEY (id);


--
-- Name: boarding_houses_listing_status_barangay_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX boarding_houses_listing_status_barangay_idx ON public.boarding_houses USING btree (listing_status, barangay);


--
-- Name: boarding_houses_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX boarding_houses_owner_id_idx ON public.boarding_houses USING btree (owner_id);


--
-- Name: notifications_recipient_id_read_at_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_recipient_id_read_at_created_at_idx ON public.notifications USING btree (recipient_id, read_at, created_at DESC);


--
-- Name: owner_application_documents_version_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX owner_application_documents_version_idx ON public.owner_application_documents USING btree (application_id, submission_version);


--
-- Name: owner_application_reviews_history_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX owner_application_reviews_history_idx ON public.owner_application_reviews USING btree (application_id, reviewed_at DESC);


--
-- Name: owner_applications_status_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX owner_applications_status_created_idx ON public.owner_applications USING btree (status, created_at DESC);


--
-- Name: reports_report_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_report_status_created_at_idx ON public.reports USING btree (report_status, created_at DESC);


--
-- Name: reservations_renter_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reservations_renter_id_status_idx ON public.reservations USING btree (renter_id, status);


--
-- Name: reservations_room_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reservations_room_id_status_idx ON public.reservations USING btree (room_id, status);


--
-- Name: rooms_house_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rooms_house_id_idx ON public.rooms USING btree (house_id);


--
-- Name: boarding_houses set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.boarding_houses FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: profiles set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: reports set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: reservations set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: reviews set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: rooms set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.rooms FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: system_settings set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.system_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: tenant_occupancies set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.tenant_occupancies FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: admin_logs admin_logs_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_logs
    ADD CONSTRAINT admin_logs_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: boarding_houses boarding_houses_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.boarding_houses
    ADD CONSTRAINT boarding_houses_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;


--
-- Name: favorites favorites_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.favorites
    ADD CONSTRAINT favorites_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.boarding_houses(id) ON DELETE CASCADE;


--
-- Name: favorites favorites_renter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.favorites
    ADD CONSTRAINT favorites_renter_id_fkey FOREIGN KEY (renter_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: house_amenities house_amenities_amenity_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.house_amenities
    ADD CONSTRAINT house_amenities_amenity_id_fkey FOREIGN KEY (amenity_id) REFERENCES public.amenities(id) ON DELETE RESTRICT;


--
-- Name: house_amenities house_amenities_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.house_amenities
    ADD CONSTRAINT house_amenities_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.boarding_houses(id) ON DELETE CASCADE;


--
-- Name: house_photos house_photos_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.house_photos
    ADD CONSTRAINT house_photos_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.boarding_houses(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_recipient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: owner_application_documents owner_application_documents_application_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_application_documents
    ADD CONSTRAINT owner_application_documents_application_id_fkey FOREIGN KEY (application_id) REFERENCES public.owner_applications(id) ON DELETE CASCADE;


--
-- Name: owner_application_reviews owner_application_reviews_application_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_application_reviews
    ADD CONSTRAINT owner_application_reviews_application_id_fkey FOREIGN KEY (application_id) REFERENCES public.owner_applications(id) ON DELETE CASCADE;


--
-- Name: owner_application_reviews owner_application_reviews_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_application_reviews
    ADD CONSTRAINT owner_application_reviews_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.profiles(id) ON DELETE RESTRICT;


--
-- Name: owner_applications owner_applications_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_applications
    ADD CONSTRAINT owner_applications_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.profiles(id) ON DELETE RESTRICT;


--
-- Name: owner_applications owner_applications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.owner_applications
    ADD CONSTRAINT owner_applications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: payments payments_reservation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES public.reservations(id) ON DELETE RESTRICT;


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: reports reports_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: reservations reservations_renter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_renter_id_fkey FOREIGN KEY (renter_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: reservations reservations_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE SET NULL;


--
-- Name: reviews reviews_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.boarding_houses(id) ON DELETE SET NULL;


--
-- Name: reviews reviews_renter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_renter_id_fkey FOREIGN KEY (renter_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: reviews reviews_reservation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES public.reservations(id) ON DELETE SET NULL;


--
-- Name: rooms rooms_house_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_house_id_fkey FOREIGN KEY (house_id) REFERENCES public.boarding_houses(id) ON DELETE CASCADE;


--
-- Name: tenant_occupancies tenant_occupancies_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_occupancies
    ADD CONSTRAINT tenant_occupancies_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE RESTRICT;


--
-- Name: tenant_occupancies tenant_occupancies_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_occupancies
    ADD CONSTRAINT tenant_occupancies_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE CASCADE;


--
-- Name: admin_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.admin_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: admin_logs admin_logs_admin_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_logs_admin_insert ON public.admin_logs FOR INSERT TO authenticated WITH CHECK ((public.is_admin() AND (admin_id = auth.uid())));


--
-- Name: admin_logs admin_logs_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_logs_admin_read ON public.admin_logs FOR SELECT TO authenticated USING (public.is_admin());


--
-- Name: amenities; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.amenities ENABLE ROW LEVEL SECURITY;

--
-- Name: amenities amenities_admin_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY amenities_admin_manage ON public.amenities TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: amenities amenities_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY amenities_public_read ON public.amenities FOR SELECT TO authenticated, anon USING (true);


--
-- Name: boarding_houses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.boarding_houses ENABLE ROW LEVEL SECURITY;

--
-- Name: boarding_houses boarding_houses_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY boarding_houses_owner_delete ON public.boarding_houses FOR DELETE TO authenticated USING (((owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)));


--
-- Name: boarding_houses boarding_houses_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY boarding_houses_owner_insert ON public.boarding_houses FOR INSERT TO authenticated WITH CHECK (((owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)));


--
-- Name: boarding_houses boarding_houses_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY boarding_houses_owner_update ON public.boarding_houses FOR UPDATE TO authenticated USING (((owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role))) WITH CHECK (((owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)));


--
-- Name: boarding_houses boarding_houses_public_or_owner_or_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY boarding_houses_public_or_owner_or_admin_read ON public.boarding_houses FOR SELECT TO authenticated, anon USING (((listing_status = 'active'::public.listing_status) OR (owner_id = auth.uid()) OR public.is_admin()));


--
-- Name: favorites; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;

--
-- Name: favorites favorites_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY favorites_owner_delete ON public.favorites FOR DELETE TO authenticated USING (((renter_id = auth.uid()) OR public.is_admin()));


--
-- Name: favorites favorites_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY favorites_owner_insert ON public.favorites FOR INSERT TO authenticated WITH CHECK (((renter_id = auth.uid()) AND (public.current_app_role() = 'renter'::public.app_role)));


--
-- Name: favorites favorites_owner_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY favorites_owner_read ON public.favorites FOR SELECT TO authenticated USING (((renter_id = auth.uid()) OR public.is_admin()));


--
-- Name: house_amenities; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.house_amenities ENABLE ROW LEVEL SECURITY;

--
-- Name: house_amenities house_amenities_owner_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY house_amenities_owner_manage ON public.house_amenities TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = house_amenities.house_id) AND (((bh.owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)) OR public.is_admin()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = house_amenities.house_id) AND (((bh.owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)) OR public.is_admin())))));


--
-- Name: house_amenities house_amenities_public_or_owner_or_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY house_amenities_public_or_owner_or_admin_read ON public.house_amenities FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = house_amenities.house_id) AND ((bh.listing_status = 'active'::public.listing_status) OR (bh.owner_id = auth.uid()) OR public.is_admin())))));


--
-- Name: house_photos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.house_photos ENABLE ROW LEVEL SECURITY;

--
-- Name: house_photos house_photos_owner_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY house_photos_owner_manage ON public.house_photos TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = house_photos.house_id) AND (((bh.owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)) OR public.is_admin()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = house_photos.house_id) AND (((bh.owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)) OR public.is_admin())))));


--
-- Name: house_photos house_photos_public_or_owner_or_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY house_photos_public_or_owner_or_admin_read ON public.house_photos FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = house_photos.house_id) AND ((bh.listing_status = 'active'::public.listing_status) OR (bh.owner_id = auth.uid()) OR public.is_admin())))));


--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications notifications_recipient_or_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_recipient_or_admin_read ON public.notifications FOR SELECT TO authenticated USING (((recipient_id = auth.uid()) OR public.is_admin()));


--
-- Name: notifications notifications_recipient_or_admin_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_recipient_or_admin_update ON public.notifications FOR UPDATE TO authenticated USING (((recipient_id = auth.uid()) OR public.is_admin())) WITH CHECK (((recipient_id = auth.uid()) OR public.is_admin()));


--
-- Name: owner_application_documents owner application documents applicant or admin read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "owner application documents applicant or admin read" ON public.owner_application_documents FOR SELECT TO authenticated USING ((public.is_admin() OR (EXISTS ( SELECT 1
   FROM public.owner_applications a
  WHERE ((a.id = owner_application_documents.application_id) AND (a.user_id = auth.uid()))))));


--
-- Name: owner_application_reviews owner application reviews applicant or admin read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "owner application reviews applicant or admin read" ON public.owner_application_reviews FOR SELECT TO authenticated USING ((public.is_admin() OR (EXISTS ( SELECT 1
   FROM public.owner_applications a
  WHERE ((a.id = owner_application_reviews.application_id) AND (a.user_id = auth.uid()))))));


--
-- Name: owner_applications owner applications applicant or admin read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "owner applications applicant or admin read" ON public.owner_applications FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR public.is_admin()));


--
-- Name: owner_application_documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.owner_application_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: owner_application_reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.owner_application_reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: owner_applications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.owner_applications ENABLE ROW LEVEL SECURITY;

--
-- Name: payments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

--
-- Name: payments payments_reservation_parties_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payments_reservation_parties_read ON public.payments FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM ((public.reservations res
     LEFT JOIN public.rooms r ON ((r.id = res.room_id)))
     LEFT JOIN public.boarding_houses bh ON ((bh.id = r.house_id)))
  WHERE ((res.id = payments.reservation_id) AND ((res.renter_id = auth.uid()) OR (bh.owner_id = auth.uid()) OR public.is_admin())))));


--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles profiles_insert_self_renter_or_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profiles_insert_self_renter_or_admin ON public.profiles FOR INSERT TO authenticated WITH CHECK ((public.is_admin() OR ((id = auth.uid()) AND (role = 'renter'::public.app_role))));


--
-- Name: profiles profiles_select_self_or_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profiles_select_self_or_admin ON public.profiles FOR SELECT TO authenticated USING (((id = auth.uid()) OR public.is_admin()));


--
-- Name: profiles profiles_update_self_or_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY profiles_update_self_or_admin ON public.profiles FOR UPDATE TO authenticated USING (((id = auth.uid()) OR public.is_admin())) WITH CHECK (((id = auth.uid()) OR public.is_admin()));


--
-- Name: reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

--
-- Name: reports reports_admin_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reports_admin_update ON public.reports FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: reports reports_authenticated_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reports_authenticated_insert ON public.reports FOR INSERT TO authenticated WITH CHECK (((reporter_id = auth.uid()) AND (public.current_app_role() = 'renter'::public.app_role)));


--
-- Name: reports reports_reporter_or_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reports_reporter_or_admin_read ON public.reports FOR SELECT TO authenticated USING (((reporter_id = auth.uid()) OR public.is_admin()));


--
-- Name: reservations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;

--
-- Name: reservations reservations_renter_owner_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reservations_renter_owner_admin_read ON public.reservations FOR SELECT TO authenticated USING (((renter_id = auth.uid()) OR public.is_admin() OR (EXISTS ( SELECT 1
   FROM (public.rooms r
     JOIN public.boarding_houses bh ON ((bh.id = r.house_id)))
  WHERE ((r.id = reservations.room_id) AND (bh.owner_id = auth.uid()))))));


--
-- Name: reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: reviews reviews_completed_reservation_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reviews_completed_reservation_insert ON public.reviews FOR INSERT TO authenticated WITH CHECK (((renter_id = auth.uid()) AND (public.current_app_role() = 'renter'::public.app_role) AND (EXISTS ( SELECT 1
   FROM public.reservations res
  WHERE ((res.id = reviews.reservation_id) AND (res.renter_id = auth.uid()) AND (res.room_id IS NOT NULL) AND (res.status = 'completed'::public.reservation_status) AND (EXISTS ( SELECT 1
           FROM public.rooms r
          WHERE ((r.id = res.room_id) AND (r.house_id = reviews.house_id)))))))));


--
-- Name: reviews reviews_public_or_owner_or_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reviews_public_or_owner_or_admin_read ON public.reviews FOR SELECT TO authenticated, anon USING (((review_status = 'visible'::text) OR (renter_id = auth.uid()) OR public.is_admin()));


--
-- Name: reviews reviews_renter_or_admin_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reviews_renter_or_admin_update ON public.reviews FOR UPDATE TO authenticated USING (((renter_id = auth.uid()) OR public.is_admin())) WITH CHECK ((public.is_admin() OR ((renter_id = auth.uid()) AND (public.current_app_role() = 'renter'::public.app_role))));


--
-- Name: rooms; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

--
-- Name: rooms rooms_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rooms_owner_delete ON public.rooms FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = rooms.house_id) AND (bh.owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)))));


--
-- Name: rooms rooms_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rooms_owner_insert ON public.rooms FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = rooms.house_id) AND (bh.owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)))));


--
-- Name: rooms rooms_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rooms_owner_update ON public.rooms FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = rooms.house_id) AND (bh.owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = rooms.house_id) AND (bh.owner_id = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role)))));


--
-- Name: rooms rooms_public_or_owner_or_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rooms_public_or_owner_or_admin_read ON public.rooms FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM public.boarding_houses bh
  WHERE ((bh.id = rooms.house_id) AND ((bh.listing_status = 'active'::public.listing_status) OR (bh.owner_id = auth.uid()) OR public.is_admin())))));


--
-- Name: system_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: system_settings system_settings_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY system_settings_admin_read ON public.system_settings FOR SELECT TO authenticated USING (public.is_admin());


--
-- Name: tenant_occupancies; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tenant_occupancies ENABLE ROW LEVEL SECURITY;

--
-- Name: tenant_occupancies tenant_occupancies_owner_or_admin_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_occupancies_owner_or_admin_manage ON public.tenant_occupancies TO authenticated USING ((public.is_admin() OR ((created_by = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role) AND (EXISTS ( SELECT 1
   FROM (public.rooms r
     JOIN public.boarding_houses bh ON ((bh.id = r.house_id)))
  WHERE ((r.id = tenant_occupancies.room_id) AND (bh.owner_id = auth.uid()))))))) WITH CHECK ((public.is_admin() OR ((created_by = auth.uid()) AND (public.current_app_role() = 'owner'::public.app_role) AND (EXISTS ( SELECT 1
   FROM (public.rooms r
     JOIN public.boarding_houses bh ON ((bh.id = r.house_id)))
  WHERE ((r.id = tenant_occupancies.room_id) AND (bh.owner_id = auth.uid())))))));


--
-- Name: tenant_occupancies tenant_occupancies_owner_or_admin_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_occupancies_owner_or_admin_read ON public.tenant_occupancies FOR SELECT TO authenticated USING ((public.is_admin() OR (EXISTS ( SELECT 1
   FROM (public.rooms r
     JOIN public.boarding_houses bh ON ((bh.id = r.house_id)))
  WHERE ((r.id = tenant_occupancies.room_id) AND (bh.owner_id = auth.uid()))))));


--
-- PostgreSQL database dump complete
--

\unrestrict GiIIGDaym2KGadnmuE3ICa4O5c0AUJlQlYQgbjylB7R8OtcsU32yfY9qX5E0qlL

