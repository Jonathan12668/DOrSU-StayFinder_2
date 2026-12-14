-- PayMongo checkout support for DOrSU StayFinder.

alter table public.payments
  add column if not exists gateway_checkout_id text,
  add column if not exists gateway_checkout_url text,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists payments_gateway_checkout_id_key
  on public.payments(gateway_checkout_id)
  where gateway_checkout_id is not null;

create index if not exists payments_reservation_status_idx
  on public.payments(reservation_id, payment_status);

create or replace function public.set_payment_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.set_payment_updated_at()
  from public, anon, authenticated;

drop trigger if exists set_payment_updated_at on public.payments;
create trigger set_payment_updated_at
before update on public.payments
for each row
execute function public.set_payment_updated_at();
