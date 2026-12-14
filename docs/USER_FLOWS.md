# User Flows — implemented connections and limitations

## Journeys and their connections

**Guest:** `/` (hero → `#discover-results`, Track my reservations → `/my-reservations` which
redirects guests to login) → search/filter (live Supabase query) → property card →
`/property/:id` → for guests, the reservation box now shows Log in / Create account links
carrying `?next=/property/:id`, so login returns the visitor to the same property.

**Renter:** Register/Login (`Auth.jsx`, honors a validated internal `next` path) →
`/account` hub (list-style; reservations, favorites, settings, owner-application status) →
discovery → property → `request_reservation` RPC → success notice now includes a
**Track my reservation** button to `/my-reservations` → status pill + pay (awaiting_payment) /
cancel (`cancel_reservation` RPC) actions. Logout in header returns to `/`.

**Become an owner:** Account hub owner section shows live application status
(pending/approved/rejected) with Apply / Correct-and-resubmit links → `/owner-application`
(grouped form, document uploads with progress, validation) → pending card now explains
"What happens next" (admin review → decision recorded → owner access granted automatically,
no self-approval anywhere).

**Owner:** `/owner` overview quick actions → `/owner/listings` (teal, read) →
`/owner/manage` (amber; Edit/Rooms/Facilities/Set pin/View/Delete dialogs all scoped to the
selected property; saves show notice and refresh the list) → `/owner/rooms` (per-property
inventory; "Add/edit rooms" opens the dialog for that property) → `/owner/reservations`
(search/status/property filters; approve/reject via `owner_decide_reservation` RPC) →
`/owner/analytics` (live charts). Header/sidebar links mirror these sections.

**Admin:** `/admin` overview (counts, users table, reports, listing moderation) →
Owner Verification Queue card → `/admin/owner-applications` (status filters, search,
document preview, confirm dialogs, rejection reason required) → decision success notice and
refreshed list; page now has a **Back to administrator dashboard** link. Approving grants
owner via `review_owner_application` RPC only.

**Authorization dead-ends fixed:** wrong-role visits previously redirected silently to `/`.
`ProtectedRoute` now explains the account-type mismatch and links to the user's own
dashboard and back to discovery. Unauthenticated visits preserve the intended destination
via `?next=` (internal paths only, `//` rejected).

## Genuinely blocked in this workspace (not simulated)
- No `.env` / Supabase project connected here, so data-backed steps (real listings,
  reservation submission against a live DB, admin decisions, RLS outcomes) could not be
  executed end-to-end. The frontend paths are wired to the existing RPCs/tables; run them
  with the migrations in `supabase/README.md` applied.
- Notifications table exists but no dispatch/UI yet; PayMongo needs deployed edge-function
  secrets. Neither is faked in the UI.
