# StayFinder Feature Inventory and Migration Traceability

> **Superseded (2026-12-15 inspection):** this inventory predates the notifications center, reviews UI, room photos and profile redesign. The current authoritative inventory is [`docs/feature-inventory.md`](./feature-inventory.md). Kept for history; do not use rows below for current status.

| Capability | Target | Status |
|---|---|---|
| Student/owner/admin roles | Supabase Auth + profiles + RLS | Implemented. Public signup creates `renter` only; owner role is granted by the admin-reviewed `review_owner_application` RPC; admin provisioning remains manual (no frontend role picker). |
| Public property discovery/search | React Discover + boarding_houses | Implemented: search, filters (price, facilities, gender, availability), map/list views. Requires configured Supabase. |
| Property detail, rooms, facilities, photos | Property page + relational tables | Implemented read flow: gallery, Property Facilities, room options, reviews, favorite toggle, reservation form. |
| Owner property management | Owner Workspace → Manage Your Properties | Implemented: create/edit/delete, listing visibility, map pin (Leaflet), Property Facilities toggles via `house_amenities`. Distinct amber treatment vs. teal "Your Listings". |
| Owner dashboard | Owner Workspace → Overview | Implemented with live counts: properties, active listings, rooms, available/occupied units, pending requests — all computed from database rows (`src/lib/analytics.js`). |
| Room management | Owner Workspace → Room Management | Implemented: grouped room inventory with per-room availability, add/edit/delete dialog, occupancy from `external_occupied_units` + holding reservations. |
| Owner analytics | Owner Workspace → Analytics (`/owner/analytics`) | Implemented: occupancy, status distribution, 6-month trend, per-property performance — live queries only; empty states when no records exist. |
| Favorites | Favorites page/table | Implemented: save from property page, list, and remove action. |
| Reservation request | `request_reservation` RPC | Implemented for room-option quantity. |
| Renter cancellation | `cancel_reservation` RPC | Implemented in UI (pending/approved only); requires `supabase/renter_cancel_migration.sql`. Direct table updates are revoked for clients, so the SECURITY DEFINER RPC performs the transition. |
| Owner approve/reject | `owner_decide_reservation` RPC | Implemented in OwnerReservations UI with status/property context. |
| Completion/review submission | reservations/reviews | Schema/RLS present; renter review submission UI remains future work. |
| Administrator workspace | Admin overview | Implemented: platform counts, user account table (read-only roles), owner application queue link, report moderation, listing activate/suspend. |
| Payments | PayMongo edge functions + payments table | Checkout/webhook edge functions included (`supabase/functions/`); requires PayMongo secrets and deployment. |
| Map & location | Leaflet + OpenStreetMap | Implemented in discovery list/map and owner location picker; listing distance from DOrSU needs verified campus coordinates. |
| Notifications | notifications table | Schema present; dispatch/UI remains future work. |
| Profile dashboard | profiles + Supabase Auth | Implemented: list-style hub, name/phone editing, password update, preferences, role-aware shortcuts, "Become a Boarding House Owner". No email-confirmation requirement. |
| Owner applications | `owner_applications`, documents, reviews | Implemented: submission, rejection/resubmission, admin document preview and approval/role grant; requires `supabase/owner_application_migration.sql`. |
