# Test Plan

## Environment prerequisites
- Supabase project configured with schema, functions, policies and seed data.
- Separate renter, owner and administrator test accounts created securely.
- Property fixtures with room capacity and external occupancy.

## Required checks
- Registration cannot create an admin role even if request metadata is modified.
- Login, logout, session restoration and password reset.
- Anonymous users can only read active listing information.
- Owners cannot read or change another owner's private property records.
- Renters cannot read or modify another renter's reservations.
- Reservation RPC rejects non-renters, past dates, invalid quantities and insufficient availability.
- Concurrent requests cannot exceed available inventory (stress-test in a real Supabase database).
- Owner approval rechecks availability and uses server-generated payment deadline.
- Expiration function only expires unpaid reservations whose deadline has passed and is safe to run repeatedly.
- Reviews require a completed reservation.
- Notifications and reports are isolated by RLS.
- Mobile UI checked at 375px, tablet, and desktop.
- `npm run build` succeeds.

No live Supabase integration tests are marked passed in this delivery because no project credentials were supplied.
