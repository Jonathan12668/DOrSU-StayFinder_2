# UI/UX Audit (Phase 1) — DOrSU StayFinder

Inspected every route in `src/App.jsx`, all pages in `src/pages/`, components in
`src/components/`, contexts, and `src/styles.css` (+ `src/styles/discover-map.css`).
Rendered homepage and login at desktop width via the in-app browser.

## Inventory
| Area | Files | Notes |
|---|---|---|
| Public discovery | `Discover.jsx` | Hero + photo bg is strong; search/filter panel, list & map views. Cards showed no price/facilities. |
| Property detail | `Property.jsx` | Gallery, facilities, rooms, reviews, sticky reservation box. Dense minified JSX. |
| Auth | `Auth.jsx` | Split-screen already (visual panel + form). No show/hide password control. |
| Renter account | `Account.jsx`, `AccountPages.jsx` | List-style profile already; favorites/reservations list rows with status pills. |
| Owner workspace | `Workspace.jsx` | Overview/listings/manage/rooms sections + dialogs; reservations page had no search/filter. |
| Owner analytics | `OwnerAnalytics.jsx` | Bar charts via CSS; labels present. |
| Admin | `Workspace.jsx` (admin), `OwnerApplications.jsx` | Counts, users table, reports, listing moderation. Table could overflow on mobile. |
| Shell | `Layout.jsx`, `styles.css` | Sticky header, mobile nav. No skip link; many 11–13px sizes. |

## Findings addressed in the redesign
1. **Tiny text** — nav/buttons/labels at 11–13px in several places; inputs below 16px (also triggers iOS zoom).
2. **Focus visibility** — no consistent `:focus-visible` ring; hover lift on buttons causes layout jitter.
3. **Property cards** omitted the two facts students compare first: lowest monthly price and Property Facilities.
4. **Hero glyph** — the ⌂ character renders inconsistently small; replaced with a Lucide icon.
5. **Owner reservations** — no search/status/property filtering despite being an operations queue.
6. **Tables** — admin users/analytics tables lack horizontal-scroll protection on small screens.
7. **Owner section identity** — Manage (amber) vs Listings (teal) existed as row themes but the active tab styling didn't reinforce it.
8. **Accessibility** — no skip-to-content link, status conveyed by color classes (text labels exist, kept), motion not gated by `prefers-reduced-motion`, sticky-header anchor jump for `#discover-results`.
9. **Touch targets** — several icon/small buttons below 44px.

Preserved: all routes, forms, validation, Supabase queries/RPCs, dialogs, and actions. Changes are a design-system layer in `styles.css` plus presentation-only JSX tweaks.
