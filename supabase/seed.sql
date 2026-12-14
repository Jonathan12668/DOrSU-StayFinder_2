insert into public.amenities(amenity_name) values ('Wi-Fi'),('Water supply'),('Electricity included'),('Laundry area'),('Kitchen access'),('CCTV'),('Study area'),('Parking'),('Air conditioning') on conflict do nothing;
-- Create demo accounts through Supabase Auth first; do not seed passwords or assign admin through public signup.
