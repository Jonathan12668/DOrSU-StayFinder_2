# DOrSU StayFinder — Mobile-First Redesign Plan (Step 1: audit + plan, no code yet)

Status: **PLAN ONLY — awaiting approval.** No files changed by this step.

---

## 1. Audit: what makes mobile feel like a compressed desktop site today

Current state (verified against the running app at 320/360/390/430px):

| # | Finding | Evidence |
|---|---------|----------|
| 1 | Styles are desktop-first with 36 `@media (max-width: …)` patches in `styles.css` (42 @media total across files); every component re-states size/position per breakpoint | `src/styles.css`, `src/styles/discover-map.css` |
| 2 | Multi-row header: brand row + account-icons row + search row ≈ 117px tall on phones; hamburger dropdown for main nav | `Layout.jsx`, `.topbar` rules |
| 3 | No bottom tab bar; primary destinations hide behind the hamburger | `.mobile-toggle` / `.nav.open` |
| 4 | Search + filters live in the header; filters already become a bottom sheet ≤760px (good pattern, but the trigger is a cramped icon button in the header) | `LandingFilters` in `Layout.jsx` |
| 5 | Dashboard section tabs (owner/profile/admin) are pill rows that wrap to ~5 stacked rows or scroll sideways | `.sf-owner-nav`, `.profile-section-nav`, `.sf-admin-nav` |
| 6 | Listing cards are desktop cards shrunk to one column — small photo, dense text meta, no facility chips/BH identity hierarchy | `Discover.jsx` feed cards |
| 7 | Tables scroll horizontally on phones (analytics table has `min-width: 600px` inside a scroll wrapper; admin tables likewise) | `.sf-table-scroll`, `.sf-admin-table-scroll` |
| 8 | Dialogs are centered desktop modals (confirm, session switch) even on phones | `ConfirmDialog.jsx`, `SessionSwitchModal.jsx` |
| 9 | Forms: inputs are desktop-height, labels beside fields in places, `inputMode`/`autocomplete` almost absent (only lat/lng in Workspace have `inputMode`) | `Auth.jsx`, `Workspace.jsx` |
| 10 | No `viewport-fit=cover`, no `env(safe-area-inset-*)` except the property mobile bar; heights use `vh` in places (mobile browser chrome jump) | `index.html` line 5 |
| 11 | Fonts are DM Sans + Manrope (Poppins is not loaded anywhere) | `tokens.css` / index.html |
| 12 | What already works and should be kept: property page has a sticky bottom Reserve bar (`≤760px`), filters bottom sheet, PhotoViewer, toast system, light/dark tokens + toggle | `Property.jsx`, `Discover-map.css` |

Root cause in one line: **layout, type, and spacing values were designed for ≥1024px and then shrunk** — so touch targets, hierarchy, and navigation all read as "small website" instead of "phone app".

---

## 2. Proposed navigation structure (per role)

**Global chrome on phones (< 960px):**
- **Slim top app bar (44–52px):** left = StayFinder wordmark (or page title inside dashboards/admin, keeping their own headers merged into this bar); right = max two icons: **Notifications** (bell, with unread dot) and **Theme** (Sun/Moon). Sign-out leaves the header entirely (see §7/D6).
- **Fixed bottom tab bar:** 5 tabs max, icon + 11–12px label, active tab in green/orange primary, `padding-bottom: env(safe-area-inset-bottom)`, elevated surface, top hairline border. Hidden ≥960px where the existing desktop top navigation returns unchanged.
- **Property detail exception:** bottom tab bar hides and the existing sticky Reserve bar takes its place (no stacked bars).

**Tabs by role (all map to existing routes — no new routes, no logic changes):**

| Role | Tab 1 | Tab 2 | Tab 3 | Tab 4 | Tab 5 |
|------|-------|-------|-------|-------|-------|
| Guest | Home (`/`) `Home` | Search (see D4) `Search` | Favorites (`/favorites` → login prompt) `Heart` | Reservations (`/my-reservations` → login prompt) `CalendarDays` | Profile (`/login`) `CircleUserRound` |
| Student | Home (`/`) `Home` | Search `Search` | Favorites (`/favorites`) `Heart` | Reservations (`/my-reservations`) `CalendarDays` | Profile (`/account`) `CircleUserRound` |
| Owner | Dashboard (`/owner`) `LayoutDashboard` | Listings (`/owner/manage`) `Building2` | Rooms (`/owner/rooms`) `BedDouble` | Reservations (`/owner/reservations`) `CalendarDays` | Profile (`/account`) `CircleUserRound` |
| Admin | Overview (`/admin`) `ShieldCheck` | Applications (`/admin/owner-applications`, badge) `ClipboardCheck` | Listings (`/admin/listings`) `Building2` | Reports (`/admin/reports`) `Flag` | More → Users / Reservations / Settings / Audit log / Activity log `MoreHorizontal` |

Icons are Lucide (already a dependency); final export names verified at implementation (e.g. `BarChart3` vs newer `ChartColumn`).

- **Owner Analytics** (`/owner/analytics`): reachable from a Dashboard quick-card + a Profile shortcuts list (see D2).
- **Notifications:** bell in the top app bar (all roles), badge dot = unread count (existing store), opens the existing notifications panel/page.
- **Account/Profile tab is active** on `/account`, `/notifications`, `/owner-application`.

---

## 3. Wireframes (390px portrait, light theme shown; dark via tokens)

### 3a. Landing
```
┌──────────────────────────────┐
│ [S] StayFinder        🔔 ☀  │  slim app bar 48px
├──────────────────────────────┤
│ ┌──────────────────────────┐ │
│ │ 🔍 Search boarding…  ⚙   │ │  prominent search + filter btn
│ └──────────────────────────┘ │
│  NEAR DORSU · MATI CITY      │
│  Find a place                 │  hero h1 clamp 27-32
│  to call home.                │
│  Explore student-friendly…    │  15px / 1.5 lh
│ ┌─────────────┐ ┌──────────┐  │
│ │  Explore    │ │  Track   │  │  48px buttons
│ └─────────────┘ └──────────┘  │
│  ○ Available ○ Mati City      │
│ ┌──────────────────────────┐  │
│ │  MAP (compact card)      │  │  tap → expands full-screen
│ │        📍 DOrSU          │  │
│ └──────────────────────────┘  │
│  Boarding houses              │
│  (◉)(◉)(◉)(◉)(◉)─ swipe ─▸   │  BH avatar rail, scroll-snap
│  Places to call home          │  h2 20px
│ ┌──────────────────────────┐  │
│ │ ┌──────────────────────┐ │  │
│ │ │      PHOTO 16:10     │ │  │  listing card (see 3b)
│ │ └──────────────────────┘ │  │
│ │  House Name    ₱2,500/mo │  │
│ │  📍 Dahican · ★4.8       │  │
│ │  [Wi-Fi][AC][Laundry]    │  │
│ └──────────────────────────┘  │
├──────────────────────────────┤
│ 🏠   🔍   ♡   📅   👤        │  bottom tab bar + safe-area
└──────────────────────────────┘
```

### 3b. Listing card (full-width, one column; 2 cols ≥600px)
```
┌──────────────────────────────┐
│ ┌──────────────────────────┐ │
│ │ PHOTO (16:10, r=16)      │ │
│ │ ● Available        ♡     │ │  status badge + favorite
│ └──────────────────────────┘ │
│ (◉) House Name        ₱2,500 │  BH avatar + name + price
│     📍 Dahican, Mati         │
│     [Wi-Fi] [A/C] [+3]       │  facility chips (max 3 + count)
│     ★4.8 · 12 reviews · 3 rooms│
└──────────────────────────────┘
```

### 3c. Filter bottom sheet
```
        · · ·  (drag handle)
┌──────────────────────────────┐
│  Filters              Reset  │
│  Barangay                    │
│  [All locations        ⌄]    │
│  Availability                │
│  (○) All (•) Available       │  segmented / radio rows
│  (○) Limited (○) Full        │
│  Sort by                     │
│  [Nearest to DOrSU      ⌄]   │
│ ┌──────────┐ ┌─────────────┐ │
│ │  Reset   │ │  Show 12    │ │  sticky footer, safe-area
│ └──────────┘ └─────────────┘ │
└──────────────────────────────┘
   (sheet slides over dimmed page)
```

### 3d. Property details
```
┌──────────────────────────────┐
│ ‹  QA House            🔗 ♡ │  slim bar, back + share/save
│ ┌──────────────────────────┐ │
│ │  ◀  PHOTO 1/6 swipe  ▶  │ │  swipe gallery + counter/dots
│ └──────────────────────────┘ │
│  House Name                  │  h1 24-27
│  📍 Address · ★4.8 (12)      │
│  ● Available · coed          │
│ ┌──────────────────────────┐ │
│ │ Facilities          ⌄    │ │  collapsible sections
│ │ Rooms & rates       ⌄    │ │
│ │ Location (mini map)      │ │
│ │ Reviews             ⌄    │ │
│ └──────────────────────────┘ │
├──────────────────────────────┤
│ ₱2,500/mo   [  Reserve  ]    │  sticky bar (tab bar hidden)
└──────────────────────────────┘
```

### 3e. Owner dashboard (segmented control, never pill rows)
```
┌──────────────────────────────┐
│ [S] Manage properties  🔔 ☀ │
│ ┌────────┬────────┬────────┐ │
│ │Overvw │Listings│ Rooms  │ │  segmented (swipe/scroll-x if
│ └────────┴────────┴────────┘ │  needed, single row, 44px)
│  (swipe segments sideways →) │
│ ┌──────────────────────────┐ │
│ │ Your listings      + Post│ │
│ │ ┌──────────────────────┐ │ │
│ │ │ PHOTO        ● Active│ │ │
│ │ │ House Name   ₱2,500  │ │ │  stacked card (was table/row)
│ │ │ 📍 Dahican · 3 rooms │ │ │
│ │ │ [Edit][Rooms][•••]   │ │ │  overflow "more" menu
│ │ └──────────────────────┘ │ │
│ └──────────────────────────┘ │
├──────────────────────────────┤
│ ▦      🏠      🛏      📅  👤 │  owner tab bar
└──────────────────────────────┘
```

Admin dashboards follow the same shell: bottom tabs (§2), tables become stacked cards (title + status + 2 key fields + `•••` actions menu), filters become the shared bottom sheet.

---

## 4. Breakpoint & fluid-sizing strategy

**Tiers (mobile-first, min-width enhancements):**
- **Base (phone, < 600px):** single column, bottom tab bar, bottom sheets, stacked cards, 48px app bar.
- **≥ 600px (large phone landscape / small tablet):** 2-column card grids (`repeat(auto-fit, minmax(260px, 1fr))`), dialogs centered (max-width 480–560px), segmented controls roomy, landing split hero.
- **≥ 960px (desktop):** bottom tab bar hidden; existing desktop top navigation, header search/filters, sidebar dashboards (admin/owner) restored exactly as today. Desktop is the *enhancement*, so nothing desktop can regress from phone rules — and every phone rule is deleted as its component converts.

**Fluid primitives (tokens in `tokens.css`, values via existing light/dark tokens):**
- Type: `--fs-display: clamp(27px, 7vw, 32px)`, `--fs-title: clamp(23px, 6vw, 28px)`, `--fs-section: clamp(19px, 5vw, 22px)`, body 15–16px, labels 12–14px (`clamp()` keeps 320px phones comfortable and 430px phones roomy without per-device breakpoints).
- Spacing: 4/8px scale tokens (`--sp-1..6`); page gutter `clamp(16px, 4vw, 24px)`.
- Media: `aspect-ratio: 16/10` (cards), `4/3` (gallery), `object-fit: cover` — no fixed px heights.
- Viewport: `viewport-fit=cover`; `env(safe-area-inset-top/bottom/left/right)` on app bar, tab bar, sheets, sticky CTAs; `dvh/svh` for sheet/panel heights (with `vh` fallback line first).
- Motion: 150–250ms ease-out transitions; `:active` scale/opacity feedback; `@media (prefers-reduced-motion: reduce)` disables them (pattern already present).
- Touch: interactive min-height 44px (48px for primary CTAs/inputs); no hover-dependent affordances.

**Conversion method (honest engineering note):** a big-bang rewrite of the ~1,500-line desktop stylesheet is the highest-risk path to desktop regressions. Instead, convert **per component/shell in the screen order below**: for each area, delete its `max-width` patches, write base phone rules, then re-add enhancements at 600/960px. End state is fully mobile-first as requested; each intermediate commit is verified at 320/390/768/1280px in light+dark before moving on.

**Commit sequence (after approval, one per step, none pushed without say-so):**
1. `feat(mobile): viewport-fit + fluid type/spacing tokens` (foundation)
2. `feat(nav): slim app bar + bottom tab bar per role; sign-out to Profile`
3. `feat(landing): search/filter sheet, BH rail, compact map card`
4. `feat(cards): image-forward listing cards (1 → 2 col)`
5. `feat(property): swipe gallery, collapsible sections, sticky Reserve bar`
6. `feat(forms): single-column forms, 48px inputs, inputmode/autocomplete, sticky submit` (auth, reservation, owner application)
7. `feat(dash): segmented controls + table→card conversion (owner, then admin)`
8. `feat(sheets): dialogs become bottom sheets on phones`
9. Final `style(mobile):”` cleanup — remove leftover max-width patches, full verification pass

---

## 5. Screen implementation order (as requested)
Landing → Search/Listings → Property details → Reservation flow → Student pages (favorites, my-reservations) → Owner dashboard + manage → Profile → Admin pages → Login/Register. (Login/Register forms ride the forms commit #6 styles but get their final visual pass last.)

## 6. Verification per commit (planned)
320 / 360 / 375 / 390 / 414 / 430 / 768px portrait + landscape spot-check, light + dark; no horizontal scroll; nothing hidden behind tab bar/notch; desktop 1280px spot-check per commit; `npm test` + `npm run lint` + `npm run build` green at each step. Cannot verify: admin pages visually (no admin test account — will flag), real-device feel (no physical phone in this environment; iframe-viewport emulation used instead).

---

## 7. Decisions needed from you

- **D1 — Fonts:** brief lists “Poppins”, but the app ships DM Sans + Manrope (earlier approved decision kept them). *Recommend: keep DM Sans/Manrope; say the word if you want Poppins added.*
- **D2 — Owner tabs:** proposed Dashboard / Listings / Rooms / Reservations / Profile. Analytics moves to a Dashboard quick-card + Profile shortcuts; Notifications stays as the app-bar bell. *Alternative: swap Rooms→Analytics. OK?*
- **D3 — Admin tabs:** proposed Overview / Applications (pending badge) / Listings / Reports / More; Users, Reservations, Settings, Audit log, Activity log live under “More” (section list). Your brief suggested Users+Settings as tabs instead. *Which five?*
- **D4 — Student “Search” tab:** there is no `/search` route — Discover lives at `/`. *Recommend: Search tab goes to `/` and focuses the search field (or opens the filter sheet if already on `/`). OK?*
- **D5 — Guest tabs:** Favorites/Reservations require login. *Recommend: tapping them (or the Profile tab) routes to `/login` with a notice. OK?*
- **D6 — Sign-out:** remove from mobile header; add a prominent Sign out button on the Profile page for every role (admin sidebar already has one → moves to Settings/Profile). Desktop header keeps its sign-out. *OK?*
- **D7 — Landing BH rail:** add a horizontally swipeable boarding-house avatar row (photo, name, tap → property) between map and feed, fed by existing active listings. *Confirm this new section is wanted.*
- **D8 — Map:** compact card on landing; tap/expand button opens the existing map full-screen (fullscreen control already exists). *OK?*
- **D9 — Breakpoint for desktop chrome:** *recommend* bottom tab bar below 960px (tablets keep the app layout, 2-col cards), full desktop top-nav from 960px up. *Or restore top nav at 768px?*
- **D10 — Tables → cards:** card face = title + status badge + two key fields + actions in a `•••` menu; full field set in an expandable detail row. Applied to admin users/listings/reservations/reports and owner analytics. *OK with this generic pattern, or per-table field lists?*
- **D11 — Dialogs as bottom sheets on mobile** (confirm-destructive, session switch, rate/review): *OK?* (Filters sheet already works this way.)
- **D12 — Property page bars:** hide the bottom tab bar there; sticky Reserve bar owns the bottom (with safe-area padding). *OK?*

**Next step:** reply with approvals/edits on D1–D12 (a simple “approved with defaults” is fine) and I’ll implement in the commit order above, stopping after each commit for your review if you prefer checkpoints.
