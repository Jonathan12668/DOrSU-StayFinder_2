# Data Dictionary (summary)

| Table | Purpose | Key relationships |
|---|---|---|
| profiles | Auth-linked people and role | id → auth.users |
| boarding_houses | Owner property listings and location | owner_id → profiles |
| rooms | Property room/pricing options and inventory | house_id → boarding_houses |
| amenities | Reusable Property Facilities catalogue | — |
| house_amenities | M:N property-to-facility junction | house_id + amenity_id |
| house_photos | Property image metadata | house_id → boarding_houses |
| favorites | Renter saved properties | renter_id + house_id |
| reservations | Requests, state, snapshots, deadlines | renter_id, room_id |
| payments | Payment attempts/references/status | reservation_id |
| reviews | Verified-stay feedback | renter_id, house_id, reservation_id |
| reports | User-submitted issue reports | reporter_id |
| tenant_occupancies | Owner-entered external occupancy quantities | room_id, created_by |
| admin_logs | Restricted administrative audit events | admin_id |
| notifications | Persistent user notifications | recipient_id |
| system_settings | Controlled platform settings | setting_key |

Column definitions and constraints are authoritative in the repo-root `schema.sql` pg_dump (18 tables); `supabase/schema.sql` is a reference subset only. See `supabase/README.md` (§Schema files).
