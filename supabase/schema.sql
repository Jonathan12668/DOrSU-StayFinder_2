-- DOrSU StayFinder PostgreSQL schema. Run in a fresh Supabase project.
create extension if not exists pgcrypto;
create type public.app_role as enum ('renter','owner','admin');
create type public.listing_status as enum ('active','hidden','inactive','suspended','archived');
create type public.pricing_type as enum ('bed_spacer','per_room','per_head');
create type public.occupancy_mode as enum ('manual','records');
create type public.reservation_status as enum ('pending','approved','awaiting_payment','confirmed','rejected','expired','cancelled','completed','refunded');
create type public.payment_status as enum ('not_configured','pending','paid','failed','refunded');
create type public.report_status as enum ('open','investigating','resolved','dismissed');

create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 full_name text not null check(length(trim(full_name)) between 2 and 120),
 email text not null unique,
 phone text,
 role public.app_role not null default 'renter',
 account_status text not null default 'active' check(account_status in ('active','suspended')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.boarding_houses (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles(id) on delete restrict,
 house_name text not null check(length(trim(house_name)) between 2 and 160), description text,
 address text not null, barangay text, latitude numeric(10,7), longitude numeric(10,7), contact_number text,
 gender_policy text not null default 'coed' check(gender_policy in ('male_only','female_only','coed')),
 cover_image text, listing_status public.listing_status not null default 'active', location_verified boolean not null default false,
 last_verified_at timestamptz, payment_deadline_hours integer not null default 24 check(payment_deadline_hours between 1 and 168),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(latitude is null or latitude between -90 and 90), check(longitude is null or longitude between -180 and 180)
);
create table public.rooms (
 id uuid primary key default gen_random_uuid(), house_id uuid not null references public.boarding_houses(id) on delete cascade,
 room_name text not null, pricing_type public.pricing_type not null, price numeric(10,2) not null check(price > 0),
 capacity integer not null default 1 check(capacity > 0), total_units integer not null default 1 check(total_units > 0),
 occupancy_tracking_mode public.occupancy_mode not null default 'records', external_occupied_units integer not null default 0 check(external_occupied_units >= 0),
 room_gender_policy text not null default 'same_as_house' check(room_gender_policy in ('male_only','female_only','coed','same_as_house')),
 notes text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(house_id,room_name), check(external_occupied_units <= total_units)
);
create table public.amenities (id uuid primary key default gen_random_uuid(), amenity_name text not null unique);
create table public.house_amenities (house_id uuid not null references public.boarding_houses(id) on delete cascade, amenity_id uuid not null references public.amenities(id) on delete restrict, primary key(house_id,amenity_id));
create table public.house_photos (id uuid primary key default gen_random_uuid(), house_id uuid not null references public.boarding_houses(id) on delete cascade, image_path text not null, sort_order integer not null default 0, created_at timestamptz not null default now());
create table public.favorites (renter_id uuid not null references public.profiles(id) on delete cascade, house_id uuid not null references public.boarding_houses(id) on delete cascade, created_at timestamptz not null default now(), primary key(renter_id,house_id));
create table public.reservations (
 id uuid primary key default gen_random_uuid(), renter_id uuid references public.profiles(id) on delete set null,
 room_id uuid references public.rooms(id) on delete set null, reservation_mode text not null default 'room_type' check(reservation_mode in ('specific_room','room_type')),
 renter_name_snapshot text, renter_email_snapshot text, house_name_snapshot text, room_name_snapshot text, owner_name_snapshot text,
 requested_quantity integer not null default 1 check(requested_quantity > 0), move_in_date date not null,
 price_per_unit numeric(10,2) not null check(price_per_unit > 0), pricing_type_snapshot public.pricing_type not null,
 deposit_amount numeric(10,2) check(deposit_amount is null or deposit_amount >= 0), renter_message text,
 status public.reservation_status not null default 'pending', payment_status public.payment_status not null default 'not_configured',
 payment_deadline timestamptz, approved_at timestamptz, confirmed_at timestamptz, cancelled_at timestamptz, completed_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.payments (
 id uuid primary key default gen_random_uuid(), reservation_id uuid not null references public.reservations(id) on delete restrict,
 amount numeric(10,2) not null check(amount > 0), payment_method text, gateway_name text, gateway_reference text unique,
 payment_status public.payment_status not null default 'pending', paid_at timestamptz, created_at timestamptz not null default now()
);
create table public.reviews (
 id uuid primary key default gen_random_uuid(), renter_id uuid references public.profiles(id) on delete set null,
 house_id uuid references public.boarding_houses(id) on delete set null, reservation_id uuid unique references public.reservations(id) on delete set null,
 renter_name_snapshot text, house_name_snapshot text, rating smallint not null check(rating between 1 and 5), comment varchar(1500),
 review_status text not null default 'visible' check(review_status in ('visible','hidden')), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.reports (
 id uuid primary key default gen_random_uuid(), reporter_id uuid references public.profiles(id) on delete set null,
 target_type text not null check(target_type in ('listing','review','location','account','reservation')), target_id uuid not null,
 reason text not null, details varchar(1500), report_status public.report_status not null default 'open', admin_note text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.tenant_occupancies (
 id uuid primary key default gen_random_uuid(), room_id uuid not null references public.rooms(id) on delete cascade,
 quantity integer not null check(quantity > 0), note varchar(500), is_active boolean not null default true,
 created_by uuid not null references public.profiles(id) on delete restrict, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.admin_logs (
 id uuid primary key default gen_random_uuid(), admin_id uuid references public.profiles(id) on delete set null,
 action text not null, target_type text not null, target_id uuid, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create table public.notifications (
 id uuid primary key default gen_random_uuid(), recipient_id uuid not null references public.profiles(id) on delete cascade,
 title text not null, body text not null, notification_type text not null, related_id uuid,
 dedupe_key text unique, read_at timestamptz, created_at timestamptz not null default now()
);
create table public.system_settings (
 setting_key text primary key, setting_value jsonb not null, updated_at timestamptz not null default now()
);
insert into public.system_settings(setting_key,setting_value) values
 ('payment_deadline_limits','{"minimum_hours":1,"maximum_hours":168}'::jsonb),
 ('campus_reference','{"latitude":null,"longitude":null,"verified":false}'::jsonb)
on conflict(setting_key) do nothing;
create index on public.boarding_houses(listing_status,barangay); create index on public.boarding_houses(owner_id);
create index on public.rooms(house_id); create index on public.reservations(renter_id,status); create index on public.reservations(room_id,status);
create index on public.reports(report_status,created_at desc); create index on public.notifications(recipient_id,read_at,created_at desc);
