# DOrSU StayFinder — Complete System Workflow Documentation

> **How to read the verification tags.** Every workflow states how it was verified:
> **SRC** = traced in source code in this inspection · **TEST** = covered by automated tests (116 passing, `npm test`) · **RT** = confirmed by actual runtime execution in a prior QA/browser session (evidence recorded in `QA-REPORT.md` / inspection history) · **MIG** = dependent on a database migration whose live application is **unverified or confirmed not applied** · **UNVERIFIED** = could not be confirmed · **NOT IMPLEMENTED** = traced and found absent. Source inspection alone is never claimed as runtime verification.

## 1. Executive overview

DOrSU StayFinder is a single-page React application (Vite) backed entirely by Supabase (PostgreSQL + PostgREST + Auth + Storage + Edge Functions). There is **no custom application server**: the browser talks directly to Supabase with the publishable/anon key, and every authorization decision that matters is enforced server-side by Postgres Row Level Security (RLS), column-level privileges, and SECURITY DEFINER RPC functions. The frontend's route guards are user-experience gating only.

Three roles exist (`public.app_role` enum): `renter` (student), `owner`, `admin`. Public sign-up always creates a `renter` (hard-coded in the `handle_new_user()` database trigger). The `owner` role is granted only by an admin-approved owner application (`review_owner_application` RPC); the `admin` role is provisioned manually in the database by a trusted operator. **Owners publish listings immediately once they hold the owner role — there is no per-listing pre-publication admin approval.** Admins review published listings afterwards and can verify, hide (unpublish), suspend (“flag”), republish, or delete them via RPC, with an audit log row and an owner notification.

The core domain loop is: student discovers a boarding house → views its social-style profile page → submits a reservation request (`request_reservation` RPC, server-side availability + validation) → owner approves/rejects (`owner_decide_reservation` RPC) → approved requests move to `awaiting_payment`, payment via PayMongo edge functions moves them to `confirmed` → stay completes → student may rate the house. Notifications are produced by database triggers and RPCs into one `notifications` table read by a bell + center page.

**Live-database caveat that affects several flows below:** migrations #7 (renter cancel), #20 (duplicate-reservation guard), #21 (room photos), #22 (profile fields) were confirmed **not applied** at the December 2026 audit; #14–#19 and #12 are unverified/partial. The app is written to degrade gracefully for most of these (tolerant fetches, friendly errors), except renter-cancel (fails) and duplicate prevention (server-side guard absent). See §12–§13 and `docs/supabase-manual-checklist.md`. **Verification: SRC + MIG.**

## 2. Complete architecture

### 2.1 Frontend structure

| Layer | Files | Role |
|---|---|---|
| Entry | `index.html` (theme boot script), `src/main.jsx` | Mounts `<App/>` in `AuthProvider`; inline script applies stored theme before first paint |
| Routing | `src/App.jsx` | All routes; lazy-loaded Workspace/Admin pages; `RouteBoundary` (ErrorBoundary + Suspense) |
| Shells | `src/components/Layout.jsx` (public/renter/owner), `src/pages/AdminLayout.jsx` (admin standalone shell) | Topbar/sidebar, nav by role, toast renderer, session-switch modal host |
| Session | `src/contexts/AuthContext.jsx`, `src/lib/sessionSync.js`, `src/lib/sessionGuard.js` | Supabase session + profile loading; cross-tab session-switch detection; pre-write session assertion |
| Pages | `src/pages/Discover.jsx`, `Property.jsx`, `Account.jsx`, `AccountPages.jsx`, `Workspace.jsx`, `OwnerAnalytics.jsx`, `OwnerApplication.jsx`, `OwnerApplications.jsx`, `Notifications.jsx`, `Auth.jsx`, `Admin*.jsx` (9 files) | One file per surface; Workspace.jsx also exports `OwnerReservations` |
| Components | `ProfileHeader/ProfileTabs/InfoCard`, `PhotoMosaic/PhotoViewer/RoomPhotoUploader`, `ImageCropDialog/EditProfileDialog`, `InteractivePropertyMap`, `ConfirmDialog`, `NotificationBell`, `ReservationSuccessDialog`, `ThemeToggle`, `ProtectedRoute`, `ErrorBoundary`, `Notice`, `AdminToasts`, `SessionSwitchModal` | Shared UI; profile components reused by Account + Property |
| Pure libs (tested) | `src/lib/map.js`, `analytics.js`, `facilities.js`, `rating.js`, `propertyReviews.js`, `notifications.js`, `adminCharts.js`, `errorMessage.js`, `reservationRequest.js`, `roomPhotos.js`, `imageProcessing.js`, `profileImages.js`, `theme.js` | Deterministic calculations over already-fetched rows; unit-tested with Vitest |
| Data-access libs | `src/lib/supabase.js` (client), `notificationsApi.js`, `sessionSync.js` | Thin PostgREST wrappers |
| Styles | `src/styles/tokens.css` (design tokens, light/dark), `src/styles.css`, `src/styles/discover-map.css` | Token-driven theming via `[data-theme]` on `<html>` |

Communication pattern: pages hold state with React hooks, fetch rows via the supabase-js client (PostgREST), compute display values with pure libs, and write through either direct table DML (only where RLS + grants allow) or **RPCs for every privileged transition** (reservations, admin actions, owner-application review, cancellation). There is no Redux/React-Query; data refetches are explicit (`load()` functions + `live` cancellation flags). **Verification: SRC.**

### 2.2 How the frontend communicates with Supabase

- Client: `createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)` in `src/lib/supabase.js`. If env vars are missing, `supabase` is null and pages render a “Supabase is not configured” state.
- Reads/writes: PostgREST (`supabase.from(table).select/insert/update/delete/upsert`), RPC (`supabase.rpc(name, args)`), Storage (`supabase.storage.from(bucket)`), Auth (`supabase.auth.*`), Edge Functions (`supabase.functions.invoke('create-paymongo-checkout', …)`).
- Every request carries the user's JWT; Postgres `auth.uid()` + RLS decide row access. The service-role key exists **only** inside edge functions (server-side), never in the frontend.
- Errors surface through `src/lib/errorMessage.js` (`friendlyError`) which maps Postgres/PostgREST codes (e.g. `42501` permission, `42703` missing column, unique-violation `23505`) to user text and migration hints. **Verification: SRC.**

### 2.3 Authentication and session management

1. Sign-up (`src/pages/Auth.jsx:86`, `submit()`): `supabase.auth.signUp({email, password, options:{data:{full_name, phone}}})`. The payload is constructed **without any role field** (comment at Auth.jsx:81). Email confirmation is disabled in Supabase Auth settings (project configuration, not code), so a session is normally available immediately.
2. Database trigger `handle_new_user()` (`supabase/functions.sql:18`, trigger `on_auth_user_created` at line 59) inserts the `profiles` row with role hard-coded to `'renter'`; name is trimmed, falling back to `'New User'` outside 2–120 chars. **SRC.**
3. Sign-in (`Auth.jsx:108`): `signInWithPassword`. Password reset request: `resetPasswordForEmail` (Auth.jsx:65); completing reset: `updateUser` in `ResetPassword` (Auth.jsx:431).
4. `AuthProvider` (`src/contexts/AuthContext.jsx:20`) subscribes to `onAuthStateChange`, loads the profile row (`refreshProfile`, line 37), exposes `{user, session, profile, loading, signOut, …}` via `useAuth()` (line 258).
5. Cross-tab safety: `sessionSync.js` records which user id loaded the page (`getPageUserId`, BroadcastChannel + storage events). If another tab signs in as a different user, `AuthContext` shows `SessionSwitchModal` (“login again” / “continue as switched user”, AuthContext.jsx:212–242). Before write actions, `assertPageSession()` (`src/lib/sessionGuard.js`) calls `supabase.auth.getUser()` (server-validated) and aborts if the server user ≠ page user. **SRC.**
6. Sign-out: `supabase.auth.signOut()` (AuthContext.jsx:223–225), with profile-preferences-aware confirmations in Account (`confirmLogout`, Account.jsx:574).

### 2.4 Roles and permission determination (frontend vs backend)

- **Source of truth:** `profiles.role` + `profiles.account_status`, read server-side by RLS helper functions `current_app_role()` / `is_admin()` (`supabase/policies.sql`) and re-checked inside every SECURITY DEFINER RPC.
- **Frontend:** `ProtectedRoute` (`src/components/ProtectedRoute.jsx`) uses the loaded profile to (a) redirect signed-out users to `/login?next=…`, (b) block missing profiles, (c) show “page is for a different account type” when `roles` prop excludes the profile role. This is **UX only** — a modified client ignoring it still hits RLS/RPC checks.
- **Backend:** direct client `UPDATE` on `profiles` is limited by **column grants** (e.g. only `full_name`, `phone`, `preferences`, and after #22 the new profile fields are grantable; `role`, `account_status`, `email` are not). Reservation status writers are RPCs; direct `UPDATE` on `reservations` is revoked. Admin RPCs re-verify `is_admin()`, refuse self-suspension/self-demotion, and write `admin_logs`. Suspension enforcement server-side additionally depends on migration #16 (`is_active_account()` folded into policies) — **MIG/UNVERIFIED live**. **SRC.**

### 2.5 Storage

Four buckets, all paths derived from ids:

| Bucket | Visibility | Path convention | Created by | Used by |
|---|---|---|---|---|
| `property-photos` | public | `{house_id}/{uuid}.ext` (gallery), `{house_id}/{room_id}/{uuid}.webp` (room photos), `{house_id}/cover/cover-{ts}.ext` (BH page cover) | #17 (+#21 policy) | Workspace PhotoManager, RoomPhotoUploader, BH Edit-page |
| `house-avatars` | public | `{owner_id}/{house_id}/avatar…` (own-folder write policies; #14a restricts to houses owned) | #14/#14a | Workspace EditListing avatar upload |
| `profile-images` | public | `{user_id}/avatar/…`, `{user_id}/cover/…` | #22 | EditProfileDialog (MIG) |
| owner-documents bucket (private) | private | per-application document paths | #4 `owner_application_migration.sql` | OwnerApplication uploads; admin preview via scoped/signed access (see §4.B3) |

Public URLs are built with `storage.from(bucket).getPublicUrl(path)` (`roomPhotos.js:19`, `profileImages.js:80`, Workspace `photoPublicUrl` at 424). Some legacy rows store a **bare storage path** in `cover_image`/`house_photos.image_path`; `roomPhotoUrl()` normalizes path-vs-URL. Uploads with progress use XHR to the Storage REST endpoint (`uploadObjectWithProgress` in `imageProcessing.js`) because supabase-js has no byte-progress API; images are validated (type/size) and transcoded to WebP ≤1600px client-side before upload. **SRC; room-photo bucket policies MIG (#21).**

### 2.6 Notifications and shared services

- **Producers (server):** triggers in `notifications_center_migration.sql` (#12) — `reservations_notify_created` (line 163), `reservations_notify_status` (223), `owner_applications_notify_admins` (246), `listings_notify_admins` (269), `reports_notify_admins` (298), `listings_notify_favoriters` (333), category mapper `notifications_set_category_trg` (98); plus direct INSERTs inside RPCs (`owner_decide_reservation` rejection/approval notices, `admin_manage_listing` owner notices, `admin_notify_owner_decision`). Rows carry `dedupe_key` (unique) to prevent duplicates; `ON CONFLICT DO NOTHING` is used in RPCs.
- **Known defect:** #12's `on_reservation_created` selects `h.name` (line 140) — column is `house_name`; migration #20 recreates the function correctly. If #12 is live without #20, the trigger would error when it fires (live state unverified; owner bell not firing suggests the trigger is absent live). **SRC + MIG.**
- **Client:** `src/lib/notificationsApi.js` (`fetchMyNotifications`, `fetchUnreadCount`, `setRead`, `softDelete` — all filtered by `recipient_id = auth.uid()` under RLS), pure helpers in `notifications.js` (categories, grouping, `relatedLink`), UI via `NotificationBell` (topbar badge) and `Notifications.jsx` (center). Soft-delete uses `deleted_at` (#12). **SRC.**
- Other shared services: toasts (renderer in `Layout.jsx`; `AdminToasts`), `ConfirmDialog` (typed-confirm + optional reason), `ErrorBoundary` per route, `friendlyError` mapping, theme service (`theme.js` + tokens). **SRC.**

### 2.7 Architecture diagram

```mermaid
flowchart TB
    subgraph Browser["Browser — React SPA (Vite)"]
        AUTH["Auth pages<br/>Auth.jsx"]
        DISC["Discover.jsx"]
        PROP["Property.jsx<br/>(BH profile page)"]
        ACC["Account.jsx + AccountPages.jsx"]
        WS["Workspace.jsx<br/>(owner)"]
        ADM["Admin*.jsx (lazy)"]
        LIB["Pure libs: map, analytics,<br/>notifications, roomPhotos,<br/>imageProcessing, errorMessage"]
        CTX["AuthContext + sessionSync<br/>+ sessionGuard"]
    end
    subgraph Supa["Supabase project"]
        AUTHN["Auth (GoTrue)"]
        PG[("PostgreSQL<br/>PostgREST + RLS + RPCs + triggers")]
        STO[("Storage buckets<br/>property-photos · house-avatars<br/>profile-images · owner docs")]
        EDGE["Edge Functions<br/>create-paymongo-checkout<br/>paymongo-webhook"]
        PAY["PayMongo (external)"]
    end
    AUTH --> AUTHN
    CTX --> AUTHN
    DISC --> PG
    PROP --> PG
    ACC --> PG
    WS --> PG
    ADM --> PG
    DISC --> STO
    PROP --> STO
    WS --> STO
    ACC --> STO
    ACC -->|functions.invoke| EDGE
    EDGE --> PG
    EDGE --> PAY
    LIB -.-> DISC & PROP & WS & ACC & ADM
```

Key property of this architecture: **there is no backend-for-frontend**. Authorization lives in Postgres; the SPA is a thin, replaceable client of PostgREST/RPC/Storage. **SRC.**

## 3. Student workflows

Role mechanics common to all student flows: the user holds a `profiles` row with `role='renter'` created by the signup trigger; `/account`, `/notifications`, `/owner-application` are wrapped in `ProtectedRoute` (App.jsx); `/favorites` and `/my-reservations` are legacy redirects to `/account?tab=favorites|reservations`. **SRC.**

### 3.1 Registration
1. Student submits the register form (`Auth.jsx` `submit()`, line 43). Client validates name/email/password locally; **no role is sent** (payload built without it, Auth.jsx:81). **SRC.**
2. `supabase.auth.signUp` (Auth.jsx:86) creates the Auth user. Trigger `handle_new_user()` inserts `profiles(id, full_name, email, phone, role='renter')`. **SRC.**
3. Because email confirmation is disabled in project settings, the session is usable immediately; `AuthProvider` loads the profile; the user lands on Discover or their `?next=` target. If confirmation were enabled, sign-up would return no session and the form shows the check-email notice — that configuration lives in the Supabase dashboard, not code. **SRC for code path; dashboard setting UNVERIFIED in this inspection.**
4. Failure: duplicate email / broker errors → `friendlyError` message in the form; no profile row is created by the client (trigger only). **SRC.**

Traceability: see Table T1 (§11).

### 3.2 Login / logout / session management
- Login: `signInWithPassword` (Auth.jsx:108). `AuthProvider.initialize()` (AuthContext.jsx:139) restores persisted sessions on reload and loads the profile (`refreshProfile`: `profiles` select by id; RLS “profiles read self or admin”, policies.sql:77).
- `?next=` return: `ProtectedRoute` encodes the attempted path; Auth redirects there after login (role-home fallback in ProtectedRoute: owner→`/owner`, admin→`/admin`, else `/account`).
- Session-switch protection: cross-tab sign-in as a different user triggers `SessionSwitchModal`; writes call `assertPageSession()` first (§2.3). **SRC.**
- Logout: `signOut()` (AuthContext.jsx:223); Account page may confirm first (`confirmLogout`, Account.jsx:574). **RT** (sessions persisted across these QA sessions).

### 3.3 Student dashboard (= Account page)
There is no separate `/student` route. The hub is `/account` (`Account.jsx`, social-profile layout): `ProfileHeader` (avatar/cover/name/role badge), `ProfileTabs` (Overview, Favorites, Reservations, Settings), overview cards (Details, Highlights, Owner details when applicable, saved-preview, recent timeline from `loadStudentStats` Account.jsx:217 / `loadStats`:319). Favorites and Reservations tabs render `AccountPages.Favorites/Reservations`. Settings tab manages name/phone/password/preferences (§3.8). **SRC; RT for layout in prior sessions.**

### 3.4 Discovering and searching boarding houses
- Page: `Discover.jsx` (`/`). URL query params are the single source of truth for search/filters/map state (Discover.jsx:145 comment; `useSearchParams`).
- Data: one PostgREST read of active listings with embedded `rooms(*)` (Discover.jsx:266) under policy “public active listings” (policies.sql:116) — signed-out reads require SELECT grants from migration #15 (MIG). Room photos then merge via tolerant `fetchRoomPhotos(roomIds)` (Discover.jsx:246; returns {} pre-#21). Favorite state: `favorites` select for the user (Discover.jsx:350).
- Client-side filtering (`filtered`, Discover.jsx:374): search text, price range, gender policy, facilities, availability — computed by `src/lib/map.js` helpers (`visibleRoomInfo`, `availabilitySummary`, distance via `haversineKm`) + `facilities.js` grouping. **No server-side search RPC exists**; all active listings are fetched and filtered in the browser. **SRC/TEST** (map/analytics units tested).
- Map: `InteractivePropertyMap` (Leaflet + markercluster), CARTO basemap when `VITE_CARTO_API_KEY` set, else OSM tiles + “Basemap key missing” diagnostic banner (absence verified at runtime in this session — banner visible, OSM tiles render). **RT/SRC.**
- Failure: PostgREST errors (e.g. missing grants pre-#15) → `friendlyError` panel instead of feed. **SRC.**

### 3.5 Viewing a boarding-house profile
Fully traced in §5 (Part 3). Summary: `Property.jsx` loads house+rooms+amenities+photos+reviews in one embedded select (line 373), merges room photos tolerantly (386), checks favorite state (399) and the viewer’s own active requests (`reloadMyActiveRequests`, 433).

### 3.6 Browsing room posts / filtering available rooms / room details
- Room “posts” are the `rooms` rows rendered in the Posts tab feed (`Property.jsx` Room options section; filters All/Available + pricing-type select + list/grid toggle, all client-side over the already-loaded rows using `visibleRoomInfo`/availability helpers). Per-card Reserve button calls `goToReserve(roomId)` (Property.jsx:594) which selects the room in the reserve panel and smooth-scrolls to it (§5). **SRC; RT** (grid/available filters + per-card reserve verified in prior session).
- “Room details” = the room card itself (price, capacity, units available, mosaic photos opening `PhotoViewer`). There is no separate room page/route. **SRC.**

### 3.7 Favorites (save / remove)
- Toggle (Discover.jsx:468–469; Property.jsx:473–474 `favorite()`): signed-in renter → `upsert({renter_id, house_id})` into `favorites`, or `delete().eq(renter_id).eq(house_id)`. Non-renters are blocked client-side with a message.
- Authorization: RLS “favorites owner rows” (policies.sql:315) scopes rows to `renter_id = auth.uid()`; table GRANTs come from migration #8 (MIG if unapplied → 42501 mapped by friendlyError).
- List: Account tab `Favorites` (AccountPages.jsx:12 `load()` line 21; `remove()` line 44) reads own rows joined to houses. Success: heart fills, toast; failure: inline error, state unchanged. **SRC.**

### 3.8 Reservation request submission + duplicate prevention
Traced fully in §6 (Part 4). Student path: reserve panel form (room select, quantity, move-in date, message) → `reserve()` (Property.jsx:479): synchronous submit-lock ref → role check → local active-request check (`findActiveRequest`, `reservationRequest.js`) → `assertPageSession()` → `supabase.rpc('request_reservation', {p_room_id, p_quantity, p_move_in_date, p_renter_message})` (line 495) → on success the returned id is appended to local active requests, form resets, `ReservationSuccessDialog` + success toast show. Server re-validates everything and rechecks availability (§6). Duplicate prevention layers: (1) UI disables/resets via local active list, (2) RPC availability math, (3) **partial unique index from migration #20 (MIG — not applied live, so server-side duplicate rejection is currently absent; the client maps its error via `isDuplicateReservationError` when present)**. **SRC; RT for submit-lock/success UI in prior session; MIG for server guard.**

### 3.9 Reservation history / cancelling
- History: Account → Reservations tab (`AccountPages.Reservations`, load at line 126): own reservations under RLS “reservations renter owner admin read” (policies.sql:333), status pills colored by `status-*` CSS classes.
- Cancel: `cancel()` (AccountPages.jsx:199) → confirm dialog → `supabase.rpc('cancel_reservation', {p_reservation_id})` (line 209). RPC (renter_cancel_migration.sql) verifies ownership and `status IN (pending, approved)`, sets `cancelled` + `cancelled_at`. **MIG: RPC not applied live — verified failing with mapped error in Dec 2026 audit; UI degrades to friendly error.** After success the list reloads; a status-change notification trigger (#12) would notify the owner (MIG). **SRC.**

### 3.10 Notifications (student)
Bell badge = `fetchUnreadCount` (`NotificationBell` + `notificationsApi.js:40`); center page `Notifications.jsx` uses `fetchMyNotifications` (offset pagination), `setRead`, `softDelete`; categorization/grouping/links are pure (`notifications.js`: `categoryOf`, `groupByDay`, `relatedLink` → routes such as `/account?tab=reservations`). RLS "notifications recipient" (policies.sql:549). Producers are server triggers/RPCs (§2.6, §7) — the student never writes notification rows for others. **SRC.**

### 3.11 Profile management + account settings
- Edit profile: `EditProfileDialog` — name/phone (column grants), bio/course/year_level/highlights (#22 MIG), avatar/cover via `ImageCropDialog` (client crop: avatar 512², cover 1500×500) → `uploadProfileBlob` to `profile-images` (MIG) → `profiles` update; old storage object removed after successful save. Pre-#22 failures (42703) map to a friendly message. **SRC/MIG.**
- Password: `updatePassword()` (Account.jsx:515) → `supabase.auth.updateUser({password})`, then a self-notification is attempted (Account.jsx:561, warn-only on failure).
- Preferences: `togglePreference()` (Account.jsx:425) writes `profiles.preferences` jsonb (#10 MIG if unapplied).
- Owner-application CTA for renters: Account loads application state (`loadOwnerApplication`, Account.jsx:385) and links to `/owner-application` (§4.B1). **SRC.**

## 4. Owner system

**Business rule (as implemented): an authorized owner may publish listings immediately. There is no admin pre-approval of listings.** Admin review happens after publication (§5). Evidence: listing creation inserts `listing_status:'active'` directly (`AddListing.submit`, Workspace.jsx ~265–295) with no approval state gating visibility; the public read policy only requires `listing_status='active'`. **SRC.**

### 4.B1 Owner registration/application
1. Renter (route guarded `roles={['renter']}`) opens `/owner-application` (`OwnerApplication.jsx`).
2. Form collects applicant/property details + declarations; documents upload to the private owner-documents bucket (≤10 MB per `owner_application_documents` check, migration #4).
3. Submit: `supabase.rpc('submit_owner_application', …)` (OwnerApplication.jsx:275). The RPC creates/versions the application + document rows with status `pending`; trigger `owner_applications_notify_admins` (#12, MIG) alerts admins.
4. Rejection → resubmission creates a new submission version (documents/reviews carry `submission_version`). **SRC.**

### 4.B2 Application review and approval → becoming owner
1. Admin opens `/admin/owner-applications` (`OwnerApplications.jsx`): lists applications, previews documents (private bucket), collects a required reason/note.
2. Decision: `supabase.rpc('review_owner_application', …)` (OwnerApplications.jsx:235) — server-side admin check, persists review row, sets application status, and **on approval updates `profiles.role='owner'`** in the same transaction. Then `admin_notify_owner_decision` RPC (line 244) inserts the applicant notification (client failure warn-only, line 249).
3. The applicant's next profile refresh reflects `owner`; `/owner/*` guards open. **SRC/RT** (flow E2E-verified in prior QA sessions).

### 4.B3 Owner dashboard
`/owner` (`Workspace.jsx:1211`) with sub-nav Overview / Your Listings / Manage Your Properties / Rooms / Reservations / Analytics. Overview cards compute from fetched rows via `src/lib/analytics.js` (`ownerTotals`): total/active properties, rooms, available/occupied units (external occupied + holding reservations), pending requests. Guard `roles={['owner']}` + RLS ownership. **SRC/TEST.**

### 4.B4 Creating a listing (+cover/gallery photos, publishing)
1. "Post boarding house" → `AddListing` dialog (Workspace.jsx:240). Optional map pin via `LocationPicker` (:50; Nominatim search `searchPlace` :145).
2. `submit()` (:265) inserts `boarding_houses` with `listing_status='active'` **immediately**, then optional first room into `rooms`. RLS "owners create own listing" (policies.sql:126) requires `owner_id = auth.uid()` + owner role server-side.
3. Photos: `PhotoManager` (:432): `handleUpload` (:459) uploads to `property-photos` at `{house_id}/{timestamp}-{rand}.{ext}`, inserts `house_photos` rows, `persistOrder` (:501) writes sort_order, `setCover` (:522) points `cover_image` at the chosen path. Avatar: `uploadAvatar` (:659) → `house-avatars` bucket + `avatar_url` (#14 MIG). Bucket policies: #17 (MIG if unapplied). **SRC.**

### 4.B5 Rooms: creation, availability, "posts"
- `ManageRooms` (Workspace.jsx:838): grouped rooms per house; `saveRoom` (:909) insert/update `rooms`; `deleteRoom` (:977) deletes room + best-effort storage cleanup (:989).
- **Room posts are not a separate entity**: a room row *is* the post on the public BH page (§6). Creating/editing a room is what publishes/updates the post. The BH-page composer deep-links here (`/owner/rooms?new=1&house=<id>`; Workspace effect ~:1288 opens dialog, then clears params).
- Availability = `total_units − external_occupied_units − active tenant_occupancies (records mode) − Σ holding reservations` — computed client-side for display (`analytics.js`) and **recomputed server-side inside `request_reservation`** (§7). Owners adjust `external_occupied_units` per room and `tenant_occupancies` rows ("owner occupancy manage", policies.sql:497).
- Room photos: `RoomPhotoUploader` stages files client-side (validate/compress via `imageProcessing.js`), uploads on save to `property-photos/{house_id}/{room_id}/{uuid}.webp`, rows in `room_photos` (position 1–6, DB trigger cap). Abandoning uploads nothing (**RT**, prior session). **MIG** for table/trigger (#21); UI tolerates absence. **SRC.**

### 4.B6 Editing property information; hide/update; delete (owner)
- `EditListing` (Workspace.jsx:606, `submit` :675) under "owners update own listing" (policies.sql:135). `FacilitiesManager` (:1149, `toggle` :1175) inserts/deletes `house_amenities` junction rows (catalogue administered in §5).
- Hide/unhide: `updateHouseStatus` (:1354) sets `listing_status`; hidden houses vanish from the public policy. Page fields (cover/tagline/house_rules) edit via `BoardingHouseEditorDialog` on the public page (§6), writing #22 columns (MIG-tolerant).
- Delete own listing: `deleteListing` (:1318) → direct `boarding_houses` delete (FK cascades rooms/photos/amenities) under "owners delete own listing" (policies.sql:148), behind ConfirmDialog. Contrast admin RPC delete (§5). **SRC.**

### 4.B7 Reservation requests: approve / reject / statuses
- `OwnerReservations` (Workspace.jsx:1566, `/owner/reservations`): `loadReservations` (:1577) reads own-house reservations (RLS read), client filters by status/property/search.
- Decision: `decideReservation` (:1624) → ConfirmDialog → `supabase.rpc('owner_decide_reservation', {p_reservation_id, p_approve})` (:1638). Server (§7.3): only `pending` decidable; approve rechecks availability → `awaiting_payment` + `payment_status='pending'` + `payment_deadline = now + house.payment_deadline_hours` (bounded by `system_settings.payment_deadline_limits`); reject → `rejected`. Both insert renter notifications (+ `admin_logs` when an admin decides). Non-owning owners are refused server-side.
- Expiry (`awaiting_payment` past deadline → `expired`) exists only as `expire_unpaid_reservations()` — **no scheduler configured in repo (§12 P-06)**. `completed` has enum/display only, **no transition setter found — NOT IMPLEMENTED** (§7.1). **SRC.**

### 4.B8 Owner notifications + analytics + profile
- Notifications: same table/center; producers: new-reservation trigger (#20 corrected; #12 original buggy), status-change trigger (#12), admin-action notices (RPCs), favorite-based listing-update trigger (#12).
- Analytics: `/owner/analytics` (`OwnerAnalytics.jsx`) over `analytics.js` — occupancy, status distribution, 6-month trend, per-property performance; empty states when no rows. **TEST** for calculations.
- Profile/account: same `/account` page with owner cards; edits identical to §3.11. **SRC.**

## 5. Admin system

### 5.C1 Admin authentication & authorization (frontend vs backend)
- **Frontend:** admin pages sit under `<ProtectedRoute roles={['admin']}>` (App.jsx) in lazy `AdminLayout`; sidebar badges via `adminBadges.js`. UI gating only.
- **Backend (actual enforcement):** RLS keyed on `is_admin()` (role read from `profiles` server-side); every mutating admin operation is a SECURITY DEFINER RPC re-checking `is_admin()` + active account, refusing self-actions, writing `admin_logs`; column grants block direct `role`/`account_status` edits. An admin session is a normal Supabase session whose profile row has `role='admin'` (manual provisioning; no UI creates admins). Suspension server-enforcement additionally needs #16 (MIG). **SRC.**

### 5.C2 Dashboard / analytics
`AdminOverview.jsx`: live counts (profiles by role, houses, pending applications, reservations, open reports — lines 75–80) + charts via `src/lib/adminCharts.js`, fed by `admin_daily_stats` RPC when present (#19 MIG; client row-bucket fallback otherwise). CSV via `buildCsv`. **SRC/TEST.**

### 5.C3 Users: view / manage / suspend / role (no delete)
- `AdminUsers.jsx` lists profiles (admin RLS read). Suspend/reactivate: ConfirmDialog with required reason (UI-collected; **RPC has no reason parameter** — AdminUsers.jsx:101) → `rpc('admin_set_user_status', {p_user_id, p_status})` (:107). Role change: `rpc('admin_set_user_role', …)` (:122). Self-row buttons disabled client-side (:189, :233) **and** refused server-side.
- **Account deletion is NOT IMPLEMENTED**: no delete-user RPC, UI, or edge function exists (traced; `auth.admin` service-role usage appears only in payment functions). Suspend is the terminal moderation state. Building deletion would require a new service-role edge function + cascade design (§12 P-09). **SRC (absence traced).**

### 5.C4 Listings monitoring / reported listings / delete listing / notify owner
- `AdminListings.jsx` actions (~:120–145): `verify` (sets `location_verified`), `unpublish` (→hidden), `republish` (→active), `flag` (→suspended; reason required in dialog but **not persisted** — RPC has no reason param, :146), `delete` (permanent; ConfirmDialog danger text).
- Execution: `supabase.rpc('admin_manage_listing', {p_house_id, p_action})` (:151). Server: admin check → status change or hard delete → `admin_logs` row → owner notification insert (present in final #13 definition, verified). Missing-function errors get an env/project-mismatch hint (:157).
- Reports: `AdminReports.jsx` reads/updates `reports` (`report_status`, `admin_note`) under "admin manage reports" (policies.sql:481); #13 adds audit trigger (MIG). Owners see own-listing reports in Workspace (`updateReportStatus`, Workspace.jsx:1339). **SRC.**

### 5.C5 Owner-applications queue
§4.B2 (same page under `/admin/owner-applications`).

### 5.C6 Activity/audit logs, settings
- `AdminAuditLog.jsx` ← `admin_logs` (admin RPCs + #13 triggers). `AdminActivityLog.jsx` ← recent live-table activity.
- `AdminSettings.jsx`: amenities catalogue CRUD (insert/delete `amenities`; admin-write policy from #11 with inline hint :56). `system_settings` has **zero frontend references** — read only inside SQL (`owner_decide_reservation` deadline limits; campus reference seed unused by code). **SRC.**

## 6. Boarding-house profile system (`src/pages/Property.jsx`)

Route `/property/:id` (App.jsx, public). The page is a social-style house page built from shared components (`ProfileHeader`, `ProfileTabs`, `InfoCard` in `src/components/`). All data loads in `Property()` effects (line 305+): main embedded select at :373 (`boarding_houses *, rooms(*), house_amenities(amenities(*)), house_photos(*), reviews(id,rating,comment,created_at,review_status,renter_id,renter_name_snapshot)`), then tolerant room-photo merge (:386), favorite state (:399), viewer's active requests (:424/:433), rating eligibility (:408). **SRC; RT for tab isolation, map re-measure, composer deep-link in prior sessions.**

### 6.1 Header: cover, avatar, badge, stats, actions
- **Cover photo:** `ProfileHeader` cover source chain = `boarding_houses.cover_url` (#22 MIG) → `cover_image` → first `house_photos` row (by sort_order) → branded gradient placeholder. Bare storage paths are normalized by `roomPhotoUrl()` (`src/lib/roomPhotos.js:19` via `getPublicUrl('property-photos')`); full URLs pass through. Pre-#22, `cover_url` is simply absent and the chain falls through. **SRC.**
- **House avatar:** `avatar_url` (#14 MIG) rendered as image, else house initials (`initialsFor`, `map.js`). The owner's personal name/avatar is **never** shown publicly (owner section is RLS-limited to listing-level facts, Property.jsx:1077 comment).
- **Verification badge:** "Location verified" chip shown iff `location_verified = true` (set by admin `verify` action, §5.C4). No other badge logic exists.
- **Stats line:** computed from loaded rows — room-type count, open/units-available (`availabilitySummary`, `map.js`), price range min–max. No hardcoded numbers. **TEST** (map.test.js).
- **Actions:** Reserve a room (`goToReserve()` → posts tab + scroll, :594) · Save (`favorite()`, §3.7) · Share (`shareProperty()` :526, `navigator.share` with clipboard fallback) · Report (`ReportDialog` :61 → insert into `reports` :87 with reporter id/target/reason; RLS "authenticated submit report" policies.sql:473) · **Edit page** (owner only, §6.3).

### 6.2 Tabs, `?tab=` synchronization, and the body grid
- Tabs (`PROPERTY_TABS`, Property.jsx:296): **posts, about, photos, facilities, location, reviews** — rendered by `ProfileTabs` (:703, roving tabindex + arrow keys, tested).
- Sync: initial tab from `?tab=` search param validated against the list (:348, default `posts`); selecting a tab writes the param (`setActiveTab` effect :353) so links are shareable/restorable. **SRC.**
- Layout: `.sf-profile-bodygrid` (:705) carries `data-tab` + `data-view` (feed list/grid). Sections are tagged `data-sec="posts|about|photos|facilities|location|reviews"` (:796–1077); CSS shows the active tab's sections and hides others (**all section logic/state is preserved, visibility is CSS-driven**). Left column `InfoCard`s (Intro incl. description/address/verified/contact + house_rules when present, Facilities chips, Photos thumbnails → viewer, Location address) render on every tab; main column swaps by tab.
- **Posts:** room feed with All/Available toggle, pricing-type select, list/grid view (`feedView`); each card shows mosaic (`PhotoMosaic` from `roomMosaicPhotos`), price/capacity/availability, and a Reserve button (`goToReserve(room.id)`). Owner-only **Create post** buttons (:906/:913) navigate to `/owner/rooms?new=1&house=<id>` (§4.B5).
- **About:** overview section (description, gender policy, contact) + owner-limited section.
- **Photos:** full gallery grid (house photos + all room photos merged by `roomMosaicPhotos`/gallery helpers); click opens `PhotoViewer` (swipe/pinch/zoom lightbox).
- **Facilities:** full `house_amenities` list grouped by `facilities.js` keyword groups (icons per amenity).
- **Location:** `InteractivePropertyMap` single-property mode + address + "Get directions to DOrSU" link (`routeToDorsuUrl`, map.js:232). The map effect calls Leaflet `invalidateSize()` when the Location tab becomes visible (hidden-container re-measure; RT-verified 622×320 with tiles).
- **Reviews:** summary (`propertyReviews.js`: average, distribution, sorting), list of visible reviews, and the rate flow: eligibility requires confirmed/completed stay ≥3 days since move-in (`rating.js` `hasStayedThreeDays` + server RLS #9); popup (`sf-rate-dismissed-{uid}` localStorage dismissal), submit via insert/update on `reviews` (:439–448; one review per reservation via unique `reservation_id`).
- **Reservation panel** (`#reserve-panel` aside, `ref={reserveRef}`): visible **only on Posts** (CSS by `data-tab`); sticky on desktop under the left cards, stacked on mobile. Contains from-price, room select (`rooms` loaded), quantity, move-in date, message, submit (`reserve()` §3.8), Save-to-favorites, role hints ("Only student accounts…"). Per-room pending state disables re-submit for a room with an active request.

### 6.3 Owner-only Edit Page (`BoardingHouseEditorDialog`, Property.jsx:150)
Rendered only when `profile.role==='owner' && h.owner_id===user.id`. Fields: cover (file pick :169 → `ImageCropDialog` aspect-3 crop → `bhCoverExtension` :141), tagline ≤80 chars, house rules ≤1000 (validated :177+). Save (:177): `assertPageSession()` → optional cover upload via `uploadProfileBlob` to `property-photos/{house_id}/cover/cover-{ts}.{ext}` with progress → `boarding_houses.update({cover_url, tagline, house_rules})` (:204). **Pre-#22:** PostgREST 42703 is caught (:210-ish) and rethrown as a friendly "run migration #22" error; nothing else is written. On success the old cover object is removed best-effort; dialog closes and page data reloads. Cancelling writes nothing (**RT**). Writes are authorized by RLS "owners update own listing" + #22 column grants (MIG). **SRC.**

### 6.4 Image retrieval pipeline (cover/gallery/room)
1. DB rows carry either full URLs or bare storage paths (`house_photos.image_path`, `cover_image`, `room_photos.storage_path`, `avatar_url`, `cover_url`).
2. `roomPhotoUrl(pathOrUrl)` (roomPhotos.js): returns as-is if `http(s)://`, else `supabase.storage.from('property-photos').getPublicUrl(path)` (:19). Avatar uses `house-avatars` bucket equivalent in Workspace/ProfileHeader paths.
3. `fetchRoomPhotos(roomIds)` (roomPhotos.js) — separate tolerant query: on 42703/missing table returns `{}` so rooms render photoless instead of breaking the page (pre-#21 behavior, MIG). **SRC; RT** (path-valued QA house photo rendered after the fix).

### 6.5 Unapplied-migration behavior on this page
- #21 absent → no room mosaics (feed priority falls back to house gallery), uploader shows friendly migration error on save.
- #22 absent → no cover/tagline/house_rules fields; Edit-page save shows the #22 hint; header falls back to gallery cover.
- #14 absent → initials avatar. #12 absent → no bell updates from triggers (page itself unaffected). **SRC.**

## 7. Reservation system (complete lifecycle)

### 7.1 Statuses (enum `public.reservation_status`, `supabase/schema.sql:7`)
`pending · approved · awaiting_payment · confirmed · rejected · expired · cancelled · completed · refunded`
Payment is tracked separately in `payment_status` enum: `not_configured · pending · paid · failed · refunded` (payments table + snapshot column on reservations).

### 7.2 Creation — student submits
1. UI validation (`Property.jsx reserve()` :479): signed-in, role `renter`, room selected, local active-request check, `assertPageSession()`, sync submit-lock.
2. RPC `request_reservation(p_room_id, p_quantity, p_move_in_date, p_renter_message)` (`functions.sql:121`, SECURITY DEFINER, `authenticated` EXECUTE only):
   - Caller must exist in `profiles` with `role='renter'` and `account_status='active'` (functions.sql:141–152).
   - Validates quantity 1–10, move-in ≥ today, message ≤1000.
   - `SELECT … FOR UPDATE` locks the room row; house must be `listing_status='active'`.
   - **Availability rechecked server-side** (:~192): `total_units − external_occupied_units − active tenant_occupancies (records mode) − Σ(requested_quantity of approved/awaiting_payment/confirmed with move_in ≥ today)`; raises `Not enough availability` if quantity exceeds it.
   - Inserts reservation `status='pending'`, `payment_status='not_configured'`, with snapshots (renter name/email, house name, room name, owner name, price, pricing type) — snapshots freeze display data even if rows later change/delete.
3. No notification is sent by this RPC itself; the owner notice comes from trigger `reservations_notify_created` (#12; corrected by #20 — MIG). **SRC.**

### 7.3 Owner decision
RPC `owner_decide_reservation(p_reservation_id, p_approve)` (`functions.sql:286`, SECURITY DEFINER):
- Locks reservation + room + house rows; caller must be active and be **admin or the owning owner** (`h.owner_id = auth.uid()`); status must be `pending` (`Only pending requests can be decided` — invalid transitions are rejected server-side).
- **Reject:** status→`rejected`; notification to renter (`dedupe_key='rejected:{id}'`, ON CONFLICT DO NOTHING); admin_logs row if admin decided.
- **Approve:** availability recomputed (same formula, holding set approved/awaiting/confirmed); loads `system_settings.payment_deadline_limits {min,max}` and validates `house.payment_deadline_hours` within bounds; status→`awaiting_payment`, `payment_status='pending'`, `payment_deadline = now + make_interval(hours => payment_deadline_hours)`, `approved_at=now`; renter notification inserted.
Note: the enum value `approved` is **never assigned by any code path found** — approval lands directly in `awaiting_payment`. `approved` exists for the cancel-window rule and legacy rows. **SRC (traced absence).**

### 7.4 Payment → confirmed (and expiry edges)
- Student clicks Pay (`AccountPages.pay()` :172) → `supabase.functions.invoke('create-paymongo-checkout')` (:180) → edge function verifies the reservation is the caller's and `awaiting_payment`, creates/updates a `payments` row, calls PayMongo, returns `checkout_url` → browser redirects.
- Webhook `paymongo-webhook/index.ts`: verifies HMAC signature + timestamp, then on `payment.paid` sets `payments.payment_status='paid'` and `reservations.status='confirmed'`, `payment_status='paid'`, `confirmed_at` (:128–138); on failure sets payment `failed` (reservation stays `awaiting_payment` until deadline). **Deployment/secrets UNVERIFIED live (MIG-adjacent).** **SRC for code.**
- Expiry: `expire_unpaid_reservations()` (functions.sql:547) flips `awaiting_payment + payment_status='pending' + deadline ≤ now` → `expired`. EXECUTE revoked from clients; **no scheduler exists in repo** → in practice expiry does not run unless an operator schedules it (§12 P-06). **SRC.**
- `completed`: **no setter** found (no RPC/UI/trigger assigns it). `refunded` (both enums): **no setter** found. Both are display-only today. **SRC (absence traced).**

### 7.5 Cancellation
- Renter: `cancel_reservation(uuid)` (#7): ownership + status ∈ {pending, approved} → `cancelled`, `cancelled_at`. **MIG — not applied live; currently errors (RT/audit).**
- Owner/admin cancellation path: none dedicated — owners reject `pending` only; once `awaiting_payment`, owner cannot cancel via UI/RPC (only expiry/payment outcomes). **SRC.**
- Effects of cancel: frees the quantity (availability formula excludes cancelled), triggers status-change notification to owner (#12, MIG). No payment refund logic exists (no payment could exist pre-approval in current flow; awaiting_payment cancel by renter is **not allowed** by the RPC's status list).

### 7.6 Duplicate prevention (layered; one layer currently missing live)
1. **Client:** submit-lock + local active-request list + pending-state disabling (Property.jsx:479+). Bypassable by direct API calls.
2. **Availability:** quantity > available rejected — does **not** stop two valid duplicates from both fitting.
3. **Server (intended):** partial unique index `reservations_renter_room_active_idx` (#20) — one of {pending, approved, awaiting_payment, confirmed} per (renter, room). **NOT APPLIED live (MIG)** → duplicates are currently possible server-side (QA observed 3 legacy pendings for one renter+room). Client maps the eventual 23505 via `isDuplicateReservationError` (`reservationRequest.js`) and refreshes its list. **SRC/MIG.**

### 7.7 Two students, same room
Both submissions run under room-row lock sequentially; the second recomputes availability including the first's holding quantity **only after approval** (pending requests do not consume availability in the formula — see §7.2: holding set excludes `pending`). Consequence, as implemented: the owner can approve requests whose combined quantity exceeds units only up to the approval-time recheck — approval of the second rechecks against `awaiting_payment/confirmed` quantities, so over-approval is prevented at approve time, but multiple `pending` requests for the last unit can coexist (first approved wins; others then fail approval with availability error surfaced in UI). **SRC.**

### 7.8 Transition authorization summary
| Transition | Actor | Mechanism | Guard |
|---|---|---|---|
| → pending | renter | `request_reservation` RPC | role+status, input, house active, availability |
| pending → awaiting_payment | owner/admin | `owner_decide_reservation(true)` | ownership/admin, status==pending, availability recheck, deadline bounds |
| pending → rejected | owner/admin | `owner_decide_reservation(false)` | ownership/admin, status==pending |
| awaiting_payment → confirmed | PayMongo webhook (service role) | edge function update | HMAC signature, payment record match |
| awaiting_payment → expired | scheduler only | `expire_unpaid_reservations()` | deadline passed; **unscheduled** |
| pending/approved → cancelled | renter (own) | `cancel_reservation` RPC (#7 MIG) | ownership, status allowlist |
| any → completed / refunded | — | — | **no setter exists** |
Direct table UPDATEs by clients are revoked; RLS read policy only (§8). Invalid transitions raise exceptions → `friendlyError` in UI. **SRC.**

### 7.9 Notifications in the lifecycle
Created: on submission (trigger→owner, #20-corrected), on decision (RPC→renter), on status change/cancel (trigger #12→counterparty), on payment confirmation the webhook's updates fire the status trigger (#12). Displayed: bell badge + center (§3.10). Every producer is server-side; the client never fabricates lifecycle notifications (except the password-change self-note, §3.11). **SRC/MIG for #12/#20 triggers.**

## 8. Database and relationship flow

Schema sources: `supabase/schema.sql` (15 tables, reference subset), root `schema.sql` pg_dump (18 tables incl. owner-application tables + all RLS enables), plus additive migrations (#5 lat/lng, #10 preferences, #12 category/deleted_at, #14 avatar_url, #20 index, #21 room_photos, #22 profile/BH fields). RLS is enabled on all 18 dump tables; `room_photos` enables RLS in #21. Enums: `app_role`, `listing_status`, `pricing_type`, `occupancy_mode`, `reservation_status`, `payment_status`, `report_status`. **SRC.**

### 8.1 Table inventory

| Table | PK | FKs (→ target ON DELETE) | Purpose / key columns | Used by features | Access (RLS summary) |
|---|---|---|---|---|---|
| `profiles` | id (=auth.users.id) | — | full_name, email(unique), phone, role, account_status, preferences jsonb (#10), avatar/cover/bio/course/year/highlights (#22) | auth, all role-gated UI | read self-or-admin; column-grant-limited self update; admin insert |
| `boarding_houses` | id | owner_id→profiles (restrict) | house_name, description, address, barangay, lat/lng, contact, gender_policy, cover_image, avatar_url (#14), cover_url/tagline/house_rules (#22), listing_status, location_verified, payment_deadline_hours | Discover, Property, Workspace, Admin | public read if active; owner CRUD own; admin manage via RPC |
| `rooms` | id | house_id→boarding_houses (cascade) | room_name, pricing_type, price, capacity, total_units, external_occupied_units, occupancy_tracking_mode | Property feed, reserve, Workspace | public if listing visible-or-owner; owner manage |
| `amenities` | id | — | amenity_name unique (facilities catalogue) | AdminSettings, Workspace toggles, Discover filters | public read; admin write (#11) |
| `house_amenities` | (house_id, amenity_id) | →houses (cascade), →amenities (restrict) | M:N junction (3NF) | Facilities displays/toggles | public read; owner manage own-house rows |
| `house_photos` | id | house_id→houses (cascade) | image_path, sort_order | galleries, covers | visible with listing; owner manage |
| `room_photos` | id | room_id→rooms (cascade) | storage_path, position 1–6, UNIQUE(room_id,position) | mosaics (#21 MIG) | visible with listing; owner manage; admin delete policy |
| `favorites` | (renter_id, house_id) | →profiles (cascade), →houses (cascade) | saved houses | toggles, Account tab | own rows only (+#8 grants MIG) |
| `reservations` | id | renter_id→profiles (set null), room_id→rooms (set null) | snapshots (names/price/type), requested_quantity, move_in_date, renter_message, status, payment_status, payment_deadline, approved/confirmed/cancelled/completed_at, deposit_amount (unused by code paths found) | reserve/decide/cancel/pay/rate, analytics | read renter·owner·admin; writes via RPCs only (client UPDATE revoked) |
| `payments` | id | reservation_id→reservations (restrict) | amount, gateway_*, payment_status, paid_at | PayMongo flow | read by reservation parties |
| `reviews` | id | renter→profiles, house→houses, reservation→reservations (unique) (all set null) | rating 1–5, comment, review_status visible/hidden, snapshots | Property reviews, rate popup | public visible; eligible-renter insert (#9); owner/admin update(hidden) |
| `reports` | id | reporter_id→profiles (set null) | target_type/id, reason, details, report_status, admin_note | Report dialog, admin/owner moderation | reporter+admin read; auth insert; admin manage |
| `tenant_occupancies` | id | room_id→rooms (cascade), created_by→profiles (restrict) | quantity, is_active, note | records-mode availability | owner manage |
| `owner_applications` | id | user_id→profiles (cascade, unique), reviewed_by→profiles | applicant/property snapshot, declarations ×4, status pending/approved/rejected, submission_version logic | application flow | applicant-or-admin read; RPC writes |
| `owner_application_documents` | id | application_id→applications (cascade) | document_type, storage_path unique, ≤10MB | verification docs (private bucket) | applicant-or-admin read |
| `owner_application_reviews` | id | application_id→applications (cascade), reviewed_by→profiles | decision, reason/note | review history | applicant-or-admin read |
| `notifications` | id | recipient_id→profiles (cascade) | title/body/type, category (#12), related_id, dedupe_key unique, read_at, deleted_at (#12) | bell/center | recipient read/update; inserts server-side (triggers/RPCs/service role) |
| `admin_logs` | id | admin_id→profiles (set null) | action, target_type/id, details jsonb | audit trail | admin read; insert via RPC/triggers |
| `system_settings` | setting_key | — | payment_deadline_limits, campus_reference | SQL functions only | admin read (policies.sql:576); **no frontend use** |

### 8.2 ERD (Crow's Foot)

```mermaid
erDiagram
    profiles ||--o{ boarding_houses : "owner_id"
    profiles ||--o{ favorites : "renter_id"
    profiles ||--o{ reservations : "renter_id"
    profiles ||--o{ notifications : "recipient_id"
    profiles ||--o{ reports : "reporter_id"
    profiles ||--o{ owner_applications : "user_id"
    profiles ||--o{ admin_logs : "admin_id"
    profiles ||--o{ tenant_occupancies : "created_by"
    boarding_houses ||--o{ rooms : "house_id"
    boarding_houses ||--o{ house_photos : "house_id"
    boarding_houses ||--o{ house_amenities : "house_id"
    boarding_houses ||--o{ favorites : "house_id"
    boarding_houses ||--o{ reviews : "house_id"
    amenities ||--o{ house_amenities : "amenity_id"
    rooms ||--o{ room_photos : "room_id"
    rooms ||--o{ reservations : "room_id"
    rooms ||--o{ tenant_occupancies : "room_id"
    reservations ||--o{ payments : "reservation_id"
    reservations ||--o| reviews : "reservation_id (unique)"
    owner_applications ||--o{ owner_application_documents : "application_id"
    owner_applications ||--o{ owner_application_reviews : "application_id"
```

Reading example: one `profiles` owner row owns many `boarding_houses`; deleting a house cascades its rooms, photos, amenity links, favorites, and (via rooms) room_photos/occupancies; deleting a reservation row is restricted by payments. **SRC from FK constraints in dump.**

### 8.3 How data moves during key operations
- **Registration:** Auth user → trigger inserts `profiles` (role forced renter) → session profile load.
- **Owner application:** RPC inserts `owner_applications` (+versioned `owner_application_documents` rows pointing at private-bucket objects) → admin review inserts `owner_application_reviews` + flips `profiles.role`.
- **Publication:** client inserts `boarding_houses(listing_status='active')` (+optional `rooms`, `house_photos`, `house_amenities`) — immediately public-readable.
- **Reservation:** RPC reads/locks `rooms`+`boarding_houses`+`profiles`, computes availability from `rooms`/`tenant_occupancies`/`reservations`, inserts `reservations` with snapshots; trigger inserts `notifications` (owner).
- **Approval:** RPC updates `reservations` (+deadline from house + `system_settings`), inserts renter `notifications` (+`admin_logs` if admin).
- **Payment:** edge function inserts/updates `payments`, webhook updates `payments` + `reservations` (+trigger notification).
- **Favorite:** upsert/delete single `favorites` row; listing-update trigger (#12) can fan out notifications to favoriters.
- **Account deletion:** **NOT IMPLEMENTED** — no flow exists (suspend only flips `profiles.account_status` via RPC + `admin_logs`). **SRC.**

### 8.4 Unused / duplicated / inconsistent schema objects (documented, unchanged)
- `system_settings` table: read only in SQL; `campus_reference` row (lat/lng null, verified=false) unused — campus coords are constants in `map.js` instead. Inconsistency between DB seed and code constants.
- `dashboard_summary` view (#3): granted to authenticated, **zero frontend references**.
- `reservations.deposit_amount`, `reservation_mode='specific_room'`: columns exist; current RPC always writes `'room_type'`, deposit never written by traced code.
- `payments.gateway_checkout_url` etc. (#6): used by edge functions (SRC).
- Duplicate policy definitions across files (intended layering, order-critical): `policies.sql` set → #16 rewrites ~21 with active-account checks; review-insert policy in #2/#9/#16; `admin_manage_listing` in #11/#12/#13; notification objects in #12 vs 12a. See `docs/supabase-manual-checklist.md` migration map. **SRC.**
- Latitude type: dump/subset `numeric(10,7)` vs #5 `double precision` (whichever applied first wins; harmless). **SRC.**

## 9. Cross-system connections

| Connection | Shared object(s) | How it works | Change-risk note |
|---|---|---|---|
| Auth ↔ all dashboards | `AuthContext`, `profiles`, `ProtectedRoute` | Session + profile drive guards/layouts; server rechecks in RLS/RPCs | Changing profile shape breaks every guard; role changes only via RPC/trigger |
| Owner application ↔ authorization | `review_owner_application` RPC, `profiles.role` | Approval transaction flips role; notification RPC follows | Only path to `owner`; bypassing it breaks the audit trail |
| Listing ↔ rooms | `rooms.house_id` FK cascade | Rooms embed in house queries (`rooms(*)`) everywhere | Deleting house cascades rooms+photos; availability math joins through house |
| Rooms ↔ reservations | `reservations.room_id`, availability formula (duplicated in `request_reservation`, `owner_decide_reservation`, client `analytics.js`) | Holding set = approved/awaiting_payment/confirmed | **Formula exists in 3 places** (2 SQL + 1 JS) — change all three together or counts diverge (§12 P-05) |
| Reservations ↔ notifications | triggers + RPC inserts, `dedupe_key` | Every transition notifies counterparties | #12 trigger bug (h.name) shows trigger fragility — #20 corrected |
| Property ↔ favorites | `favorites` PK + RLS | Toggles on Discover/Property; list in Account | Favoriters fan-out trigger (#12) depends on this table |
| Property ↔ reviews | `reviews.house_id/reservation_id` | Eligibility from reservation status+move_in; summary in `propertyReviews.js` | #9 policy + `rating.js` must agree |
| Admin moderation ↔ visibility | `admin_manage_listing` RPC, `listing_status`, `location_verified` | Status flips instantly change public policy visibility | Reason for flag is UI-only (not persisted) |
| Storage ↔ images | bucket policies + path conventions + `roomPhotoUrl` | Rows store path or URL; buckets public | #14a tightening shows policy-order sensitivity |
| DB ↔ analytics | live row fetches + pure libs; `admin_daily_stats` RPC (#19) | No materialized stats tables (except unused `dashboard_summary` view) | RPC vs fallback produce same shapes via `adminCharts.js` |

## 10. Visual workflow diagrams

### 10.1 Architecture
See §2.7 (actual components only).

### 10.2 Student workflow
```mermaid
flowchart TD
    A[Register → trigger creates renter profile] --> B[Login → AuthContext loads profile]
    B --> C[Discover: fetch active listings + filters]
    C --> D[Open BH page ?tab=posts]
    D --> E{Choose room → Reserve}
    E --> F[request_reservation RPC<br/>validate + availability recheck]
    F -->|error| G[Friendly error, form kept]
    F -->|ok pending| H[Success dialog + toast]
    H --> I[Owner decides]
    I -->|reject| J[Notification → student]
    I -->|approve → awaiting_payment| K[PayMongo checkout → webhook]
    K -->|paid| L[confirmed]
    K -->|deadline passes, if scheduled| M[expired]
    B --> N[Account: favorites / reservations / cancel#7 / rate after 3 days]
```

### 10.3 Owner workflow
```mermaid
flowchart TD
    A[Renter applies + documents] --> B[Admin reviews → role=owner]
    B --> C[Workspace: create house<br/>status=active immediately]
    C --> D[Add rooms / photos / facilities / pin]
    D --> E[Public BH page live]
    E --> F[Reservation arrives → bell]
    F --> G[Approve → awaiting_payment + deadline<br/>or Reject → rejected]
    G --> H[Hide/edit/delete own listing anytime]
    I[Analytics from live rows] -.-> C
```

### 10.4 Admin workflow
```mermaid
flowchart TD
    A[Login as admin profile] --> B[Overview counts + charts]
    B --> C[Users: suspend / reactivate / role<br/>RPC + admin_logs, self blocked]
    B --> D[Applications: approve → owner role]
    B --> E[Listings: verify / unpublish / republish<br/>flag→suspended / delete]
    E --> F[RPC writes admin_logs + owner notification]
    B --> G[Reports: resolve / note<br/>Settings: amenities catalogue]
    C -.->|suspend| H[account_status<br/>server block needs #16]
```

### 10.5 Authentication & authorization
```mermaid
sequenceDiagram
    participant U as User browser
    participant A as Supabase Auth
    participant DB as Postgres trigger/RPC/RLS
    U->>A: signUp(email, pw, metadata WITHOUT role)
    A->>DB: on_auth_user_created
    DB->>DB: handle_new_user() INSERT profiles role=renter
    U->>A: signInWithPassword
    A-->>U: JWT session
    U->>DB: PostgREST/RPC with JWT
    DB->>DB: auth.uid() → RLS + column grants + RPC rechecks
    U->>DB: assertPageSession() getUser() before writes
    Note over U,DB: Frontend guards are UX only; server decides
```

### 10.6 Reservation lifecycle (state diagram)
```mermaid
stateDiagram-v2
    [*] --> pending : student request_reservation
    pending --> awaiting_payment : owner/admin approve (deadline set)
    pending --> rejected : owner/admin reject
    pending --> cancelled : renter cancel (#7 MIG)
    approved --> cancelled : renter cancel (#7 MIG)<br/>note: no code assigns "approved" today
    awaiting_payment --> confirmed : PayMongo webhook paid
    awaiting_payment --> expired : expire_unpaid_reservations()<br/>(no scheduler configured)
    confirmed --> completed : NO SETTER EXISTS
    pending --> refunded : NO SETTER EXISTS
    rejected --> [*]
    cancelled --> [*]
    expired --> [*]
    completed --> [*]
```

### 10.7 Notification lifecycle
```mermaid
sequenceDiagram
    participant E as Event (RPC/trigger/webhook)
    participant DB as notifications table
    participant C as Client (bell/center)
    E->>DB: INSERT (recipient, title, body, type, category via trigger, dedupe_key)
    C->>DB: fetchMyNotifications / fetchUnreadCount (RLS own rows)
    C->>DB: setRead / softDelete (deleted_at)
    Note over E,DB: duplicates suppressed by UNIQUE dedupe_key + ON CONFLICT DO NOTHING in RPCs
```

### 10.8 Property image upload & retrieval
```mermaid
sequenceDiagram
    participant O as Owner (Workspace / BH Edit page)
    participant C as Client crop/compress (canvas → WebP)
    participant S as Storage bucket (public)
    participant DB as Postgres row (path)
    participant V as Visitor browser
    O->>C: pick file → validate size/type → crop/resize
    C->>S: XHR upload {house_id}/{room_id}/{uuid}.webp (progress)
    S-->>C: object stored
    C->>DB: insert/update row with storage_path (on Save only)
    V->>DB: fetch rows (path or URL)
    V->>S: getPublicUrl(path) → <img src>
    Note over DB,S: abandoning dialog before Save uploads nothing (staged client-side)
```
Room-management diagram = §4.B5 steps (house → rooms → photos → availability inputs); listing-creation = §4.B4. Database relationships = §8.2 ERD.

## 11. Implementation traceability

Legend: SRC/TEST/RT/MIG/UNVERIFIED/NOT IMPLEMENTED as defined in the preamble. Line numbers refer to the working tree at inspection time.

### T1 Registration → first session
| Step | User action | Frontend file | Function/hook | Backend/service | DB table | Result | Evidence |
|---|---|---|---|---|---|---|---|
| 1 | Submit register form | `src/pages/Auth.jsx:43` | `submit()` | — | — | Client validation | SRC |
| 2 | (auto) | `src/pages/Auth.jsx:86` | `supabase.auth.signUp` (no role in payload) | Auth | `auth.users` | User created | SRC |
| 3 | (auto) | — | trigger `on_auth_user_created` | `handle_new_user()` functions.sql:18 | `profiles` INSERT role='renter' | Profile row | SRC |
| 4 | Land in app | `AuthContext.jsx:139` | `initialize()`/`refreshProfile()` | PostgREST read | `profiles` | Session+profile state | SRC |

### T2 Discover → BH page → reserve
| Step | User action | Frontend file | Function/hook | Backend/service | DB table | Result | Evidence |
|---|---|---|---|---|---|---|---|
| 1 | Browse/search | `Discover.jsx:266,374` | load + `filtered` | PostgREST | `boarding_houses, rooms` | Feed+map | SRC; grants MIG (#15) |
| 2 | Open house | `Property.jsx:373` | `load()` embedded select | PostgREST | houses/rooms/amenities/photos/reviews | Page data | SRC/RT |
| 3 | Merge room photos | `Property.jsx:386` | `fetchRoomPhotos` | PostgREST (tolerant) | `room_photos` | Mosaics or none | SRC; MIG (#21) |
| 4 | Click card Reserve | `Property.jsx:594` | `goToReserve(roomId)` | — | — | Room selected + scroll | SRC/RT |
| 5 | Submit form | `Property.jsx:479,495` | `reserve()` + submit-lock | RPC `request_reservation` | `reservations` INSERT pending | id returned → dialog+toast | SRC/RT; guard MIG (#20) |
| 6 | (auto) | — | trigger `reservations_notify_created` | DB trigger | `notifications` | Owner bell | MIG (#12/#20) |

### T3 Owner: apply → approve → publish → rooms
| Step | User action | Frontend file | Function/hook | Backend/service | DB table | Result | Evidence |
|---|---|---|---|---|---|---|---|
| 1 | Submit application | `OwnerApplication.jsx:275` | `submit_owner_application` RPC | RPC + bucket upload | `owner_applications(+documents)` | pending | SRC |
| 2 | Admin approves | `OwnerApplications.jsx:235,244` | `review_owner_application` + `admin_notify_owner_decision` | RPCs | `owner_application_reviews`, `profiles.role`, `notifications` | role=owner | SRC/RT |
| 3 | Post house | `Workspace.jsx:265` | `AddListing.submit()` | PostgREST insert | `boarding_houses` status=active | **Immediately public** | SRC |
| 4 | Add photos | `Workspace.jsx:459` | `PhotoManager.handleUpload` | Storage + insert | `house_photos` | Gallery/cover | SRC; MIG (#17) |
| 5 | Save room (+photos) | `Workspace.jsx:909` | `ManageRooms.saveRoom` (+uploader) | Storage XHR + insert | `rooms`, `room_photos` | Room post live | SRC; MIG (#21) |

### T4 Reservation decision → payment → confirmed
| Step | User action | Frontend file | Function/hook | Backend/service | DB table | Result | Evidence |
|---|---|---|---|---|---|---|---|
| 1 | Approve/reject | `Workspace.jsx:1624,1638` | `decideReservation` → RPC | `owner_decide_reservation` | `reservations`, `notifications`, (`admin_logs`) | awaiting_payment+deadline / rejected | SRC |
| 2 | Pay | `AccountPages.jsx:172,180` | `pay()` | Edge `create-paymongo-checkout` | `payments` | checkout_url redirect | SRC; deploy UNVERIFIED |
| 3 | (auto) paid | — | webhook handler | Edge `paymongo-webhook` (HMAC) | `payments`, `reservations`→confirmed | confirmed | SRC; UNVERIFIED live |
| 4 | Deadline passes | — | `expire_unpaid_reservations()` | (nobody calls it) | `reservations`→expired | **Does not run automatically** | SRC (absence) |

### T5 Cancel / favorite / review / report
| Step | User action | Frontend file | Function/hook | Backend/service | DB table | Result | Evidence |
|---|---|---|---|---|---|---|---|
| 1 | Cancel reservation | `AccountPages.jsx:199,209` | `cancel()` → RPC | `cancel_reservation` (#7) | `reservations`→cancelled | **Fails live today** | MIG |
| 2 | Save favorite | `Property.jsx:468` / `Discover.jsx:468` | `favorite()` upsert/delete | PostgREST | `favorites` | Saved state | SRC; grants MIG (#8) |
| 3 | Rate house | `Property.jsx:439` | `submitReview()` | insert/update (RLS #9) | `reviews` | Visible review | SRC; MIG (#9) |
| 4 | Report listing | `Property.jsx:61,87` | `ReportDialog.submit` | PostgREST insert | `reports` | open report → admin queue | SRC |

### T6 Admin moderation
| Step | User action | Frontend file | Function/hook | Backend/service | DB table | Result | Evidence |
|---|---|---|---|---|---|---|---|
| 1 | Suspend user | `AdminUsers.jsx:107` | confirm → RPC | `admin_set_user_status` | `profiles`, `admin_logs` | suspended (self blocked) | SRC; server block MIG (#16) |
| 2 | Change role | `AdminUsers.jsx:122` | RPC | `admin_set_user_role` | `profiles`, `admin_logs` | role changed | SRC |
| 3 | Delete account | — | — | — | — | **NOT IMPLEMENTED** | SRC (absence) |
| 4 | Flag/delete listing | `AdminListings.jsx:151` | `runAction` → RPC | `admin_manage_listing` (#13 final) | `boarding_houses`, `admin_logs`, `notifications` | suspended/deleted + owner notified | SRC; MIG (#11–13 state) |
| 5 | Resolve report | `AdminReports.jsx` | update | PostgREST + audit trigger (#13) | `reports`, `admin_logs` | status noted | SRC; MIG |

## 12. Problems and inconsistencies (documented, not fixed)

Severity: H/M/L. All items below were left exactly as found.

| ID | Sev | Problem | Evidence |
|---|---|---|---|
| P-01 | H | **Renter cancel fails live**: `cancel_reservation` RPC (#7) not applied; UI shows mapped error. | Dec-2026 audit; AccountPages.jsx:209 RPC exists in code only. MIG-dependent. |
| P-02 | H | **No server-side duplicate guard live**: #20 partial unique index unapplied; duplicates possible via API (client checks bypassable). | functions.sql has no duplicate check (availability only); index only in #20 file. MIG. |
| P-03 | H | **#12 trigger references non-existent column** `h.name` in `on_reservation_created`; if #12 applied without #20, reservation inserts risk trigger errors / owner notices silently missing. | notifications_center_migration.sql:140 vs #20:87 corrected. |
| P-04 | M | **`approved` status unreachable**: approval jumps pending→awaiting_payment; enum value retained for cancel window/legacy. Cancel RPC allows `approved`, decide RPC never sets it. | functions.sql:286+ traced; no setter. |
| P-05 | M | **Availability formula duplicated in 3 places** (request RPC, decide RPC, client analytics) — drift risk. | functions.sql ~192 & ~430; `analytics.js` roomAvailability. |
| P-06 | M | **Expiry never runs**: `expire_unpaid_reservations()` defined + revoked from clients, zero schedulers in repo (pg_cron mentioned only in comments). `awaiting_payment` can strand forever. | functions.sql:547; repo-wide search. New inactive script provided separately (not applied). |
| P-07 | M | **`completed`/`refunded` unreachable**: no setter for reservation completion or refunds anywhere (app/SQL/edge). Reviews eligibility treats `completed` as qualifying but nothing sets it — confirmed suffices in practice. | Traced absence; `rating.js`, webhook sets only paid/confirmed/failed. |
| P-08 | M | **Admin flag reason not persisted**: dialog requires reason for flag/suspend but RPC has no reason parameter (code comments admit). Audit has action only. | AdminListings.jsx:146–151; AdminUsers.jsx:101. |
| P-09 | M | **No admin account deletion** (spec-brief assumption false): suspend-only. Deletion would need service-role design (auth user + cascade). | Traced absence (§5.C3). |
| P-10 | M | **Payments unverified end-to-end**: edge deployment/secrets/webhook URL cannot be confirmed from repo; if undeployed, Pay button errors via invoke failure path. | AccountPages.jsx:180; functions/ exist. UNVERIFIED. |
| P-11 | M | **Suspension is frontend-only until #16 applied**: suspended JWTs keep API access (route guards only). #16 status unverified live. | supabase/README audit ("files 16–19 not yet applied"); MIG. |
| P-12 | L | **Pending requests don't consume availability**: multiple students can hold pending claims on last unit; over-approval prevented only at approve-time recheck (by design in SQL, but surprising). | functions.sql holding-set lists. |
| P-13 | L | **Owner cannot cancel awaiting_payment** (only reject pending); houses' payment_deadline_hours bounds validated against settings row that has no admin UI. | decide RPC pending-only; settings seeded in schema.sql:91. |
| P-14 | L | **Unused DB objects**: `dashboard_summary` view, `system_settings.campus_reference`, `reservations.deposit_amount`, `specific_room` mode — zero traced frontend use. | §8.4. |
| P-15 | L | **Two schema truths**: root dump (18 tables) vs subset (15) + latitude type mismatch numeric vs double; docs previously contradicted (corrected in inspection docs pass — code/SQL unchanged). | F-06/F-12 in inspection-report.md. |
| P-16 | L | **Notification category duplication**: 12a duplicates subset of #12 (deliberate remediation, idempotent) — final state depends on operator running both in right order. | migration map in supabase-manual-checklist.md. |
| P-17 | L | **CARTO key absent locally** → OSM fallback + banner (runtime-verified this session). .env.local recreation pending (key rotation advised). | map.js:20; browser RT. |
| P-18 | L | **No tests for page-level flows** (Auth, Workspace CRUD, Account, Admin pages) — lib/component units only (116 tests). | TEST inventory in inspection-report F-23. |

## 13. Unverified areas & manual verification requirements

1. **Live migration state for #6, #8–#19** (esp. #12 vs 12a vs #13 ordering, #16 enforcement, #17 bucket): run probes in `docs/supabase-manual-checklist.md` §0. (UNVERIFIED — no live access in this task.)
2. **PayMongo**: deploy status, secrets, webhook registration, test-mode purchase. (UNVERIFIED)
3. **Email confirmation setting** in Supabase Auth dashboard (assumed disabled per docs; code handles both). (UNVERIFIED)
4. **pg_cron availability + any dashboard-created schedules** outside the repo. (UNVERIFIED)
5. **Owner-document private-bucket preview path** in admin UI under real files (code traced; live bucket policies MIG-dependent on #4). (SRC only in this pass)
6. **Admin console runtime behavior** (no admin session in this environment): traced in code; recommend a signed runtime pass (suspend test user → API denial check is the key #16 test).
7. **Campus coordinates**: `map.js` constants vs the seeded `campus_reference` (null/false) — distances display from the code constant; independent verification still required per README.
8. **Clean-clone install** (`npm ci` from scratch) not re-run in this documentation pass; lockfile was in sync (`npm ls` clean) during inspection.

## 14. Glossary

| Term | Meaning |
|---|---|
| Renter / student | `profiles.role='renter'`; default self-registered role. "Student" in UI copy. |
| Owner | `role='owner'`, granted only via approved owner application. Manages own houses/rooms. |
| Admin | `role='admin'`, manually provisioned. Moderates users/listings/reports/applications. |
| RPC | Postgres function called via PostgREST `supabase.rpc(...)`; most are SECURITY DEFINER. |
| RLS | Row Level Security policies on every table; evaluated per JWT (`auth.uid()`). |
| BH page | Boarding-house social profile page (`/property/:id`, §6). |
| Room post | A `rooms` row as displayed in the BH feed — same entity, no separate posts table. |
| Holding set | Reservations consuming availability in formulas: approved/awaiting_payment/confirmed (NOT pending). |
| Snapshot columns | Denormalized names/price copied onto `reservations`/`reviews` at write time. |
| dedupe_key | Unique notification key preventing duplicate notifications per event. |
| CARTO/OSM | Basemap providers; CARTO needs `VITE_CARTO_API_KEY`, else OSM fallback. |
| MIG (#nn) | Migration numbered in `supabase/README.md` order; see `docs/supabase-manual-checklist.md`. |
