# DOrSU StayFinder — React + Vite + Supabase

This is the migrated React/Vite application foundation built from the supplied PHP/MySQL MVP. It retains the core product direction and existing property image assets while replacing the old runtime with Supabase/PostgreSQL-oriented modules.

## Requirements
- Node.js 20+ recommended
- A Supabase project
- npm

## Local setup
1. Extract the project.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` using the Supabase publishable/anon key only.
5. In Supabase SQL Editor, run `supabase/schema.sql`, then `supabase/functions.sql`, then `supabase/policies.sql`, then `supabase/seed.sql`.
6. Run `supabase/owner_application_migration.sql` after the base schema, functions, and policies. This additive migration creates the owner-application tables, private document bucket and policies, and trusted submit/review functions. Do not execute it against production until reviewed and backed up.
7. In Supabase Auth settings, keep the Email provider enabled and **Confirm email disabled**. Every public signup creates a `renter` account; users apply for owner access from their Account page, and only administrator approval grants the `owner` role.
8. Configure Auth redirect URLs and create an administrator account through a trusted manual provisioning process. Never allow public self-registration as admin.
9. Run `npm run dev`.
10. Run `npm run build` before deployment.

## Current implementation scope
- React + Vite routing and responsive layout.
- Supabase Auth context and renter/owner/admin route guards.
- Public active-property discovery and property details.
- Property Facilities display, room options, favorites save, renter reservation list.
- Owner/admin dashboard foundations.
- PostgreSQL schema for the legacy entities plus notifications and system settings.
- RLS policy set, profile bootstrap trigger, reservation request and owner decision RPCs, expiration function, dashboard summary view.
- Owner application and manual verification workflow with administrator approval, private verification documents, rejection/resubmission history, and server-side role assignment.
- Preserved original sample property images under `public/property-images/`.

## Important limitations
This is a migration foundation, not a claim of a fully tested production marketplace. No Supabase credentials or MySQL database dump were included in the uploaded ZIP. Existing live user/property/reservation records have not been imported. Some legacy workflows still need their React screens and Supabase operations completed (owner CRUD, admin moderation UI, report submission UI, review submission UI, map view, notifications UI, payment processing/webhooks, and complete specific-bed allocation). The `payments` schema is not a live payment gateway. The scheduled expiration function must be configured with Supabase Cron or another trusted scheduler. The campus reference coordinates must be independently verified before distance calculations are enabled.

## Data migration
See `docs/DATA_MIGRATION_PLAN.md`. Keep the original MySQL database and archive unchanged until a verified import and restore test are complete.

## Security
- Frontend uses only the Supabase publishable/anon key.
- Do not add service-role keys to any `VITE_` variable.
- The auth-user trigger ignores submitted roles and creates new profiles as `renter`; it does not bulk-update existing legitimate owners or administrators.
- Owner application submission and review are performed by trusted database functions. Direct table writes and applicant role changes are not granted to authenticated clients.
- Owner verification files are stored in the private `owner-application-documents` bucket. Applicants can access their own files and administrators can access files only when signed in through the app; never make this bucket public.
- Admin role provisioning must be performed through a trusted administrative process.
- For an existing Supabase project, apply the updated `supabase/functions.sql` so future signups always receive the `renter` role. It does not downgrade existing profiles. Apply `supabase/owner_application_migration.sql` only after verifying the existing helper functions and backing up the project.
- Review and test all RLS policies in a live Supabase project before using real data.

## PayMongo GCash/Maya payment setup

1. Apply `supabase/payment_migration.sql` after the base schema and existing migrations.
2. Deploy `supabase/functions/create-paymongo-checkout` and `supabase/functions/paymongo-webhook` with the Supabase CLI.
3. Set these Edge Function secrets; never put them in Vite or `.env` variables beginning with `VITE_`:
   - `PAYMONGO_SECRET_KEY`
   - `PAYMONGO_WEBHOOK_SECRET`
   - `APP_BASE_URL`, for example `https://your-app.vercel.app`
4. In PayMongo, register the webhook URL:
   `https://<project-ref>.supabase.co/functions/v1/paymongo-webhook`
5. Subscribe to checkout/payment paid and failed webhook events.
6. Verify an approved reservation creates a GCash/Maya checkout, successful webhook events set the payment and reservation to paid/confirmed, and failed events set payment status to failed.
7. Configure `paymongo-webhook` with JWT verification disabled in Supabase; it authenticates PayMongo using the webhook HMAC signature instead.

## Project documentation
See `docs/` for feature inventory, migration plan, data dictionary, normalization notes, ERD relationships, test plan, and test results.

DOrSU StayFinder - Discover Map Update

FILES IN THIS PATCH
1) src/pages/Discover.jsx
   Replaces the Discover page with Map/List view, OpenStreetMap tiles, property pins,
   map-side property list, safe popup content, barangay/property search, and an
   opt-in browser geolocation button.
2) src/styles/discover-map.css
   Styles the map, side panel, responsive layout, and owner location picker.
3) src/pages/Workspace.jsx
   Adds a Set/Update location action to each owner's listing. Owners can search a
   place, use browser location, or click the map to select the exact point, then
   save latitude/longitude to their own listing.
4) supabase/map_location_migration.sql
   Adds nullable latitude/longitude fields and range/pair constraints. Existing
   properties remain unmapped until their owners select a real location.

BEFORE USING
A. Ensure Leaflet is installed in the project:
   npm install leaflet
B. Run supabase/map_location_migration.sql ONCE in Supabase SQL Editor.
C. Copy the three src files into the matching folders, replacing the old files.
D. Restart Vite. Run npm run build.

IMPORTANT
- Do not rerun the SQL migration if it has already been successfully applied; it is
  idempotent, but it is still a database schema change and should only be run once.
- Map tiles use OpenStreetMap. The owner location search uses the public Nominatim
  search endpoint and requires an internet connection. Browser geolocation requires
  user permission and a secure context (localhost or HTTPS).
- Listings without latitude/longitude are intentionally not shown as pins. Owners
  must set their actual property location.
- Owner location saving uses the authenticated Supabase client and the existing
  boarding_houses ownership RLS policy. If your live update policy does not permit
  owners to update their own listing coordinates, the save will fail safely; do not
  weaken RLS to make it work. Verify your current policy before changing it.
- This patch does not change App.jsx, Layout.jsx, Account.jsx, auth, or reservation
  logic.
