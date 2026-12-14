# Test Results

Last verified locally in this workspace (Node + Vite):

- `npm install` — completed.
- `npm test` — **passed**: 8/8 Vitest unit tests in `src/lib/analytics.test.js`
  (room availability, occupancy clamping, status summaries, per-property grouping,
  monthly trend buckets, empty-data behaviour).
- `npm run build` — **passed**: Vite production build completes
  (one pre-existing chunk-size warning for the main bundle; not a failure).
- `npm run preview` smoke check — app HTML served successfully on localhost.
- UI redesign verification (built preview, in-app browser): homepage and login rendered with no console errors and no horizontal overflow; computed styles confirm 16px inputs, 44px button/nav targets, 14.5px nav text; password show/hide toggle verified (password → text, aria-label updates); skip-link present. Property-card price/facilities and owner-reservation filters are data-driven and need a configured Supabase project with listings/reservations to display records.
- Supabase SQL execution — **not run here**; migrations must be applied to the
  target project (see `supabase/README.md`). Run in order:
  `schema.sql` (exported production schema) → `policies.sql` → `functions.sql` →
  `owner_application_migration.sql` → `map_location_migration.sql` →
  `payment_migration.sql` → `renter_cancel_migration.sql`.
  Skip any migration whose objects already exist in the live project.
- RLS integration tests (cross-user access, owner scoping, admin-only RPCs) —
  **not run here**; require a configured Supabase project with seeded test
  accounts for renter, owner, and admin. See `docs/TEST_PLAN.md`.
- Vercel deployment — **not run here**; set `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY` in Vercel and add the production URL to Supabase
  Auth redirect URLs. Never deploy the service-role key to the frontend.

Do not represent the not-run items above as passing.
