BEGIN;

-- =========================================================
-- DORSU STAYFINDER - OWNER APPLICATION & VERIFICATION
-- =========================================================
-- Creates owner application records, document metadata,
-- review history, private Storage policies, and secure RPCs.
--
-- Execute once against the linked StayFinder Supabase project.
-- The transaction ensures an error rolls back this migration.
-- =========================================================

-- =========================================================
-- 1. OWNER APPLICATION TABLE
-- =========================================================

create table if not exists public.owner_applications (
  id uuid primary key,
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  applicant_full_name text not null,
  applicant_email text not null,
  applicant_phone text not null,
  applicant_relationship text not null check (applicant_relationship in ('property_owner','property_manager')),
  property_name text not null,
  property_address text not null,
  property_description text not null,
  property_contact text not null,
  number_of_rooms integer not null check (number_of_rooms between 1 and 500),
  declaration_information_accurate boolean not null check (declaration_information_accurate),
  declaration_documents_authentic boolean not null check (declaration_documents_authentic),
  declaration_authorized_to_manage boolean not null check (declaration_authorized_to_manage),
  declaration_owner_responsibilities boolean not null check (declaration_owner_responsibilities),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  submission_version integer not null default 1 check (submission_version > 0),
  rejection_reason text,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint owner_applications_review_state check (
    (status = 'pending' and rejection_reason is null and reviewed_by is null and reviewed_at is null)
    or (status = 'approved' and rejection_reason is null and reviewed_by is not null and reviewed_at is not null)
    or (status = 'rejected' and rejection_reason is not null and length(trim(rejection_reason)) > 0 and reviewed_by is not null and reviewed_at is not null)
  )
);

create index if not exists owner_applications_status_created_idx
  on public.owner_applications(status, created_at desc);

-- =========================================================
-- 2. APPLICATION DOCUMENT METADATA
-- =========================================================

create table if not exists public.owner_application_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.owner_applications(id) on delete cascade,
  submission_version integer not null check (submission_version > 0),
  document_type text not null check (document_type in (
    'identity_document','ownership_proof','authorization_proof','property_photo'
  )),
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size_bytes bigint not null check (file_size_bytes between 1 and 10485760),
  uploaded_at timestamptz not null default now()
);

create index if not exists owner_application_documents_version_idx
  on public.owner_application_documents(application_id, submission_version);

-- =========================================================
-- 3. APPLICATION REVIEW HISTORY
-- =========================================================

create table if not exists public.owner_application_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.owner_applications(id) on delete cascade,
  submission_version integer not null check (submission_version > 0),
  decision text not null check (decision in ('approved','rejected')),
  rejection_reason text,
  reviewed_by uuid not null references public.profiles(id) on delete restrict,
  reviewed_at timestamptz not null default now(),
  constraint owner_application_reviews_reason check (
    (decision = 'approved' and rejection_reason is null)
    or (decision = 'rejected' and rejection_reason is not null and length(trim(rejection_reason)) > 0)
  )
);

create index if not exists owner_application_reviews_history_idx
  on public.owner_application_reviews(application_id, reviewed_at desc);

-- =========================================================
-- 4. ROW LEVEL SECURITY AND TABLE PRIVILEGES
-- =========================================================

alter table public.owner_applications enable row level security;
alter table public.owner_application_documents enable row level security;
alter table public.owner_application_reviews enable row level security;

drop policy if exists "owner applications applicant or admin read" on public.owner_applications;
create policy "owner applications applicant or admin read"
  on public.owner_applications for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "owner application documents applicant or admin read" on public.owner_application_documents;
create policy "owner application documents applicant or admin read"
  on public.owner_application_documents for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.owner_applications a
      where a.id = application_id and a.user_id = auth.uid()
    )
  );

drop policy if exists "owner application reviews applicant or admin read" on public.owner_application_reviews;
create policy "owner application reviews applicant or admin read"
  on public.owner_application_reviews for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.owner_applications a
      where a.id = application_id and a.user_id = auth.uid()
    )
  );

revoke all on public.owner_applications from anon, authenticated;
revoke all on public.owner_application_documents from anon, authenticated;
revoke all on public.owner_application_reviews from anon, authenticated;
grant select on public.owner_applications to authenticated;
grant select on public.owner_application_documents to authenticated;
grant select on public.owner_application_reviews to authenticated;

-- =========================================================
-- 5. PRIVATE STORAGE BUCKET AND ACCESS POLICIES
-- =========================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'owner-application-documents',
  'owner-application-documents',
  false,
  10485760,
  array['application/pdf','image/jpeg','image/png','image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "owner application documents upload own path" on storage.objects;
create policy "owner application documents upload own path"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'owner-application-documents'
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'renter'::public.app_role
        and p.account_status = 'active'
    )
    and (storage.foldername(name))[1] = auth.uid()::text
    and array_length(storage.foldername(name), 1) = 2
  );

drop policy if exists "owner application documents read authorized" on storage.objects;
create policy "owner application documents read authorized"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'owner-application-documents'
    and (
      public.is_admin()
      or exists (
        select 1
        from public.owner_application_documents d
        join public.owner_applications a on a.id = d.application_id
        where d.storage_path = name and a.user_id = auth.uid()
      )
    )
  );

drop policy if exists "owner application documents delete unlinked own uploads" on storage.objects;
create policy "owner application documents delete unlinked own uploads"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'owner-application-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not exists (
      select 1 from public.owner_application_documents d where d.storage_path = name
    )
  );

-- =========================================================
-- 6. SECURE APPLICATION SUBMISSION RPC
-- =========================================================

create or replace function public.submit_owner_application(
  p_application_id uuid,
  p_applicant_phone text,
  p_applicant_relationship text,
  p_property_name text,
  p_property_address text,
  p_property_description text,
  p_property_contact text,
  p_number_of_rooms integer,
  p_declaration_information_accurate boolean,
  p_declaration_documents_authentic boolean,
  p_declaration_authorized_to_manage boolean,
  p_declaration_owner_responsibilities boolean,
  p_documents jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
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
$$;

revoke all on function public.submit_owner_application(
  uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean,boolean,jsonb
) from public, anon, authenticated;
grant execute on function public.submit_owner_application(
  uuid,text,text,text,text,text,text,integer,boolean,boolean,boolean,boolean,jsonb
) to authenticated;

-- =========================================================
-- 7. SECURE ADMIN REVIEW RPC
-- =========================================================

create or replace function public.review_owner_application(
  p_application_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns public.owner_applications
language plpgsql
security definer
set search_path = public
as $$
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

revoke all on function public.review_owner_application(uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.review_owner_application(uuid,text,text)
  to authenticated;

COMMIT;
