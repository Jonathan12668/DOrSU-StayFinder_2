# StayFinder Feature Inventory and Migration Traceability

| Existing capability (from legacy README/source) | New target | Status in this delivery |
|---|---|---|
| Student/owner/admin roles | Supabase Auth + profiles + RLS | Public signup creates `renter`; verified owner applications are approved by administrators; admin provisioning remains manual |
| Public property discovery/search | React Discover + boarding_houses | Implemented; requires configured Supabase |
| Property detail, rooms, facilities, photos | Property page + relational tables | Read flow implemented; owner CRUD not yet complete |
| Owner property/room/occupancy management | Owner workspace + tables | Partial; create/edit forms remain |
| Favorites | Favorites page/table | Read and save action implemented; remove action remains |
| Reservation request | request_reservation RPC | Implemented for room-option quantity; specific bed allocation needs extension |
| Owner approve/reject | owner_decide_reservation RPC | SQL function implemented; owner UI action remains |
| Completion/review | reservations/reviews | Schema/RLS present; UI submission workflow remains |
| Reports/admin monitoring | reports/admin_logs | Schema/RLS present; admin management UI remains |
| Payment scaffolding | payments/reservations | Schema only; no payment gateway or webhook |
| Map | Leaflet dependency planned | Map page not yet rebuilt |
| Distance from DOrSU | system_settings campus_reference | Not enabled; exact campus coordinates must be verified |
| Notifications | notifications table | Schema present; full notification UI/dispatch remains |
| Profile dashboard | Existing profiles table + Supabase Auth | Overview, role-based summaries, name/phone editing, password updates, preferences, and confirmed logout implemented; photo upload awaits a profile field and Storage setup |
| Owner applications | `owner_applications`, document/review history, private Storage bucket | Applicant submission and rejection/resubmission, secure administrator document preview, and trusted approval/role assignment implemented; requires `supabase/owner_application_migration.sql` |
