-- Missing foreign-key indexes (audit F-11).
-- Run in the Supabase SQL Editor in any order after the base schema.
-- Idempotent: CREATE INDEX IF NOT EXISTS with the same names already used
-- by the exported schema for the indexes that exist. Only genuinely
-- missing FK indexes are added; nothing is dropped.

-- Reviews are embedded/filtered by house on Discover + Property pages.
create index if not exists reviews_house_id_idx
  on public.reviews (house_id);

-- Photo galleries load by house (and sort by sort_order).
create index if not exists house_photos_house_sort_idx
  on public.house_photos (house_id, sort_order);

-- Payment lookups by reservation (account page + webhooks).
create index if not exists payments_reservation_id_idx
  on public.payments (reservation_id);

-- Occupancy records load by room (owner workspace).
create index if not exists tenant_occupancies_room_id_idx
  on public.tenant_occupancies (room_id);

-- Reverse side of the house_amenities junction (amenity -> houses).
-- The composite PK already covers (house_id, amenity_id) prefix lookups.
create index if not exists house_amenities_amenity_id_idx
  on public.house_amenities (amenity_id);

notify pgrst, 'reload schema';
