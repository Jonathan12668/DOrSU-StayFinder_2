BEGIN;

-- Add optional map coordinates to boarding-house listings.
-- Existing listings remain valid and will not receive invented coordinates.
ALTER TABLE public.boarding_houses
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.boarding_houses'::regclass
      AND conname = 'boarding_houses_latitude_range_check'
  ) THEN
    ALTER TABLE public.boarding_houses
      ADD CONSTRAINT boarding_houses_latitude_range_check
      CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.boarding_houses'::regclass
      AND conname = 'boarding_houses_longitude_range_check'
  ) THEN
    ALTER TABLE public.boarding_houses
      ADD CONSTRAINT boarding_houses_longitude_range_check
      CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.boarding_houses'::regclass
      AND conname = 'boarding_houses_coordinates_pair_check'
  ) THEN
    ALTER TABLE public.boarding_houses
      ADD CONSTRAINT boarding_houses_coordinates_pair_check
      CHECK (
        (latitude IS NULL AND longitude IS NULL)
        OR (latitude IS NOT NULL AND longitude IS NOT NULL)
      );
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS boarding_houses_coordinates_idx
  ON public.boarding_houses (latitude, longitude)
  WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

COMMENT ON COLUMN public.boarding_houses.latitude IS
  'Latitude selected by the property owner for map display.';
COMMENT ON COLUMN public.boarding_houses.longitude IS
  'Longitude selected by the property owner for map display.';

COMMIT;
