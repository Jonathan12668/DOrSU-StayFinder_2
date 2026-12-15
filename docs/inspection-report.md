# DOrSU StayFinder — Full Inspection Report

## Summary (unattended run — read this first)

**Safety point created before any change:** git tag + branch `backup-before-cleanup` at `fa88dd8`; working tree committed clean (`e4ca699`). Nothing was pushed, deployed, or run against the live database. No SQL file that may already have been applied was edited; corrections are new files or documentation only.

**What was done**
- Phase 0: complete feature inventory with authoritative-implementation map → `docs/feature-inventory.md` (commit `145b97e`).
- Phase 1: redundancy / conflict / workflow inspection of code, CSS, routes, git history, dependencies, env wiring, tests and docs (this report).
- Phase 2: safe, evidence-backed fixes only — dead `reload` state in Workspace, unused catch variables, and documentation corrections (README, DEPLOY, supabase/README ordering incl. the two unnumbered files, DATA_DICTIONARY authority pointer, stale-inventory banner). Each verified with tests/lint/build.
- Phase 3: migration map + manual Supabase checklist → `docs/supabase-manual-checklist.md`, including one NEW optional scheduler script (commented-out cron, does nothing until you uncomment).
- Phase 4: final tests/lint/build + workflow re-check from code (no live data touched).

**What was skipped and why**
- No file or code deletion: every candidate (dead CSS classes, one unreferenced JPG, an unused export) is listed below with evidence but **kept**, per the conservative rule. See `docs/decisions-needed.md`.
- No dependency moves (`typescript`, vite plugins) — cosmetic, lockfile churn risk.
- No CSS selector surgery — `src/styles.css` line 4 is one 17k-character minified block; removing rules there without visual regression testing is unsafe.
- No live verification (DB contents, edge-function deployment, real email/scheduler state) — prohibited in unattended mode; marked **unverified**.

**What failed** — nothing attempted failed; baseline and post-fix runs are green (116 tests, lint 0 errors, build passes). Items that could not be verified are listed at the end.

**Review first**
1. `docs/supabase-manual-checklist.md` — the exact SQL execution order, pre-checks and verification queries. **Do not skip the #20 duplicate pre-check** (reject the 2 legacy QA pendings first).
2. Findings F-02/F-03 (unapplied migrations with live impact) and F-01 (CARTO key rotation).
3. `docs/decisions-needed.md` — 10 items with recommendations; default taken was **keep everything**.

---

## Executive summary — top 10 risks

1. **Live DB is behind the code.** Migrations #20 (duplicate-reservation guard), #21 (room photos), #22 (profile fields), #7 (renter cancel) — and possibly #14–#19 — are not applied (per Dec 2026 audit in `supabase/README.md`). Until applied: duplicate active requests are possible server-side, renter Cancel fails, room photos/profile images silently absent. (F-02)
2. **Migration #12 contains a broken trigger definition** (`on_reservation_created` selects `h.name`; the column is `house_name`). Harmless only because #20 (which fixes it) is the documented successor; applying #12 alone to a fresh project breaks reservation inserts when the trigger fires. (F-03)
3. **CARTO API key exists in local git checkpoint refs** (`refs/t3/orchestration-v2/checkpoints/*`, ~35-char value). Master and origin/master are clean (verified). Rotate the key anyway; do not push checkpoint refs. (F-01)
4. **`policies.sql` is not re-runnable** (30 plain `CREATE POLICY`, no `DROP IF EXISTS`). Re-running it after a partial failure errors out. (F-04)
5. **Order-critical redefinitions:** `admin_manage_listing` defined in #11, #12, #13; policies defined in `policies.sql` then dropped/recreated in #16. Running out of order silently regresses security fixes. The documented order (11 → 12 → 13 …) is safe; the checklist enforces it. (F-05)
6. **Two schema files disagree.** Root `schema.sql` (pg_dump, 18 tables) is authoritative; `supabase/schema.sql` (15 tables, no RLS enables, missing owner-application tables) is reference-only — but root `README.md` step 5 tells a fresh setup to run the subset. A fresh project built from the subset alone would be missing tables and RLS. (F-12)
7. **Unpaid-reservation expiry has no scheduler in the repo.** `expire_unpaid_reservations()` exists but nothing schedules it; `awaiting_payment` requests may never expire. (F-20)
8. **PayMongo payments are unverified end-to-end** (edge-function deployment + secrets + webhook not confirmable from the repo). (F-21)
9. **Stale documentation** in README/DEPLOY.md/feature inventory contradicts current code (photo manager and report submission exist; DEPLOY still says "through #19" and `origin main`). Risk: following DEPLOY.md deploys incomplete DB. (F-13/F-14/F-17)
10. **~163 CSS classes appear unused** (strong substring evidence), concentrated in the original pre-redesign stylesheet block. Bloat + confusion risk, but removal needs visual regression; kept pending decision. (F-10)

## Findings table

Severity: C=critical H=high M=medium L=low I=info. Effort: S/M/L. "Auto-fix" = safe to fix unattended.

| ID | Cat | Sev | Finding (evidence) | Recommended fix | Effort | Auto-fix |
|---|---|---|---|---|---|---|
| F-01 | SEC | H | CARTO key material in local checkpoint refs only. `git log --all -p -S VITE_CARTO_API_KEY= -- .env*` shows 55-char lines under `refs/t3/orchestration-v2/checkpoints/*`; on `master` and `origin/master` only the 46-char placeholder in `.env.example` exists. | Rotate CARTO key (user action); never push checkpoint refs; recreate `.env.local` with rotated key. | S | No (user key action) |
| F-02 | DATA | H | Migrations not applied live: #20, #21, #22, #7 confirmed unapplied in Dec 2026 audit (`supabase/README.md` "Applied status"); #14–#19 unverified live. Live effects: duplicate reservations possible, renter cancel fails, room photos/profile fields absent, landing may error without #15. | User runs checklist in order. Code already degrades gracefully. | S (user) | No (SQL prohibition) |
| F-03 | DATA | H | `supabase/notifications_center_migration.sql:140` — `select h.owner_id, h.name …` (`name` column does not exist; correct is `house_name`). `#20` §4a recreation fixes it (`reservation_duplicate_guard_migration.sql:87`). | Always run #20 after #12 on fresh projects; on live DB #20 alone installs the fix. Documented in checklist. | S | No (covered by #20) |
| F-04 | DATA | M | `supabase/policies.sql`: 30 plain `CREATE POLICY`, 0 `DROP POLICY IF EXISTS` → second run fails. Other files use drop-first pattern. | Keep (may already be applied; editing prohibited). Checklist warns: run once; if partial, prefer dump restore. Optional future idempotent wrapper = decision D-04. | M | No |
| F-05 | DATA | M | Layered redefinitions: `admin_manage_listing` in #11/#12/#13; `on_listing_*` in #12/#13; policy set in `policies.sql` replaced by #16 (drop+create, verified lines 57+); `notifications_category_fix` duplicates a subset of #12. Hardening (#13) version includes the notification insert (verified), so documented order 11→12→13 is safe. | Enforce order via checklist; added unnumbered files to `supabase/README.md` order (12a/14a). | S | Yes (docs) |
| F-06 | DATA | L | Latitude type mismatch: dump/subset `numeric(10,7)` vs `map_location_migration.sql` `double precision` ADD COLUMN IF NOT EXISTS. Harmless (whichever ran first wins; app treats as number). | None; recorded in migration map. | S | No action |
| F-07 | CODE | L | Dead state: `src/pages/Workspace.jsx:1230` `const [reload, setReload] = useState(0)` — `setReload` never called (grep: only lines 1230, 1283); effect dep on `reload` is inert. | Removed state + dep. Verified by tests/lint/build. | S | **Yes — done** |
| F-08 | CODE | L | Unused catch bindings `catch (e)` ×2 in `src/pages/Property.jsx:459,464` (lint `no-unused-vars`). | Renamed to `_e`. | S | **Yes — done** |
| F-09 | CODE | L | Baseline 12 lint warnings, 0 errors; 9 remain after F-07/F-08 fixes: exhaustive-deps ×6 (Workspace `loadReservations`/`loadPhotos`, Account `selected`, InteractivePropertyMap `point`/`markersRef`, AdminUsers `setSelectedId`), react-refresh ×3. (`supabaseConfigError` unused-export is F-26, not a lint warning.) | Exhaustive-deps reviewed case-by-case → decision D-07 (current behavior intentional load-on-mount patterns; changing deps risks load loops). | M | Partial |
| F-10 | CSS | M | ~163 CSS classes with zero substring references in `src/**` + `index.html` (script evidence). Clusters: original design block (`propertycard`, `filter-panel`, `detailgrid`, …), old account page (`profile-hero-*`, `profile-summary-*`), old owner pages (`sf-owner-management-*`, `sf-owner-listings-*`), old property header (`sf-prop-header*`). False positives identified and excluded: template-built `status-*`, `payment-*`, `gallery-*`, `sf-mosaic-*`, `sf-toast-*`, `sf-confirm-btn-*`. `src/styles.css` line 4 is 17,021 chars (minified legacy block). | Dedicated CSS cleanup commit with visual regression per page range. Until then kept — decision D-01. | L | No |
| F-11 | CSS | L | 21 `!important` uses in stylesheets; `.topbar` selector appears 6× (media-query overrides, expected). z-index catalogue: Leaflet panes 500–700 inside map containers vs app chrome 30–80 — no collision proven. | Leave; revisit during D-01 cleanup. | M | No |
| F-12 | DOC/DATA | M | `supabase/schema.sql` subset: 15 tables, 0 `ENABLE ROW LEVEL SECURITY`, missing `owner_application_*` (3 tables present in root dump's 18). Root `README.md:22` instructs running subset for fresh setup and orders functions before policies, contradicting `supabase/README.md` (policies before functions). `docs/DATA_DICTIONARY.md` last line claims subset is authoritative — contradicts `supabase/README.md` ("repo-root schema.sql … Authoritative"). | README step 5 + DATA_DICTIONARY corrected to point at root dump for fresh builds. Subset file kept (reference). | S | **Yes — done** |
| F-13 | DOC | M | `README.md` "Current limitations" claims no owner photo upload UI and no in-app report submission. Both exist: Workspace photo manager + `RoomPhotoUploader`; report insert at `src/pages/Property.jsx:87`. | Limitations paragraph corrected. | S | **Yes — done** |
| F-14 | DOC | M | `DEPLOY.md` outdated: "currently through #19", `git push -u origin main` (branch is `master`), omits #20–#22 and unnumbered files. | Updated to #22 + correct branch + unnumbered files note. | S | **Yes — done** |
| F-15 | DOC | L | `notifications_category_fix_migration.sql` (#12a) and `house_avatars_owner_only_migration.sql` (#14a) absent from the numbered order in `supabase/README.md`. | Added as 12a (alternative to #12, selective) and 14a (must run after #14, before any re-run of #14). | S | **Yes — done** |
| F-16 | DOC | L | `docs/FEATURE_INVENTORY.md` stale (notifications/reviews "future work"; favorites described as standalone page). | Superseded banner added pointing to `docs/feature-inventory.md`; file kept. | S | **Yes — done** — actually applied as banner edit |
| F-17 | GIT | M | 14 commits ahead of `origin/master`, 89 total. Fast-forward push would be safe mechanically (no divergence), but unattended rules prohibit push. Checkpoint refs contain key material (F-01) — pushing `--all` would be dangerous; normal push would not include them. | User pushes `master` normally when ready. | S | No (prohibited) |
| F-18 | WF | L | `reservation_status='refunded'` unreachable: enum exists (`supabase/schema.sql`), no setter in app, SQL, or edge functions (webhook sets paid/failed/confirmed only, `paymongo-webhook/index.ts:128-163`). Payment `refunded` likewise unset. | Keep enum values (dropping enum values is destructive); documented. Decision D-05. | S | No |
| F-19 | WF | M | `expire_unpaid_reservations()` defined (`functions.sql:547`, EXECUTE revoked) but no scheduler configured anywhere in repo (pg_cron only mentioned as optional comment in #12). Awaiting-payment requests may never expire. | New optional script `supabase/expire_scheduler_setup.sql` (commented cron.schedule, verification query inside). User enables. | S | **Yes — file created, inactive** |
| F-20 | WF | M | Payments unverified: edge functions exist (HMAC verified webhook), payment migration #6 exists, pay button in `AccountPages.jsx:181`. Deployment/secrets/webhook URL cannot be confirmed without live access. | Checklist section: deploy functions, set secrets, test with PayMongo test mode. | M | No |
| F-21 | DEP | L | `typescript` in `dependencies` but zero `.ts/.tsx` under `src/` (edge functions are Deno TS, not built by Vite). `vite` + `@vitejs/plugin-react` also under `dependencies`. `npm ls` clean; lockfile in sync. | Keep (decision D-06); moving risks install churn for zero runtime benefit. | S | No |
| F-22 | WF | I | No admin "delete account" feature exists — suspend/reactivate only, with confirm+reason dialog, self-suspend blocked in UI (`AdminUsers.jsx:189`) and server RPC. Task brief assumed delete exists; it does not. | None. If delete is a product requirement → decision D-08 (needs service-role edge function design). | L | No |
| F-23 | TEST | M | 116 tests pass; no skipped tests. Coverage is lib-heavy (analytics, map, notifications, images…) + a few components; no tests for Auth flow, Workspace CRUD, Account page, admin pages. | Add page-level tests incrementally (future work, not attempted unattended). | L | No |
| F-24 | SEC | I | No secret patterns (`sk_live`, JWT-shaped strings) in tracked working tree files (filenames scanned; `.env.local` absent + gitignored). Edge functions use `SUPABASE_SERVICE_ROLE_KEY` server-side only. Frontend uses anon key only. | None. | — | — |
| F-25 | DATA | L | Root `schema.sql` dump predates avatar_url/room_photos/profile fields (no `avatar_url` matches in dump) — snapshot staleness, expected for a dump. | Regenerate dump after migrations applied (checklist final step, optional). | S | No |
| F-26 | CODE | L | `supabaseConfigError` exported but never imported (`src/lib/supabase.js:12`, 1 ref = definition). 25 other "unused exports" are internal+tested helpers (verified each). | Keep (public config surface). Decision D-02. | S | No |
| F-27 | ASSET | L | `public/property-images/8c560e0c….jpg` (12 KB) unreferenced in code (only in `docs/LEGACY_SOURCE_FILES_REVIEWED.txt`); sibling `c2e9d758….jpg` is the CSS hero image. | Keep pending decision D-03. | S | No |
| F-28 | DOC | L | README live-URL + screenshots still `TODO` placeholders; no `engines` field (README says Node 20+; current env Node 26 builds fine). | Placeholders left for user (need real URL/screenshots). No engines change (could block installs). | S | No |

## Safe to delete (verified unused) — NOT deleted, pending your go-ahead

Per instructions, nothing below was deleted. Evidence standard: zero substring references across `src/**` (non-test), `index.html`, and SQL/docs where applicable, after excluding dynamic-template false positives.

1. **CSS classes** (~150 after exclusions): original-design block (`filter-panel`, `propertycard`, `detailgrid`, …), old account page (`profile-hero-*` etc.), old owner pages (`sf-owner-management-*`, `sf-owner-listings-*`, `sf-owner-map-*`, `sf-owner-delete-button`, `sf-owner-empty-*`), old property header (`sf-prop-header`, `sf-prop-pill`, …), `sf-owner-dashboard`, `sf-owner-stat-icon`, `photo-link`, `verified-pill`, `tiny`, `gallery-image`, `detail-gallery`, `property-facilities`, `sf-profile-minimap`, `sf-mosaic-*` **excluded** (dynamic). Full candidate list reproducible via the scan described in F-10.
2. **`public/property-images/8c560e0c65abf5d1139c41f968dd6549.jpg`** — unreferenced in code.
3. **`supabaseConfigError` export** — defined, never imported.

## Needs my decision

See `docs/decisions-needed.md` (D-01…D-10). Conservative default applied everywhere: **keep**.

## Cleanup plan (commit-sized, for after your review)

1. CSS dead-rule removal (F-10) — one commit per page family, screenshot each at 390/768/1280 + dark.
2. Remove unreferenced JPG (F-27) + `supabaseConfigError` (F-26) if you approve.
3. exhaustive-deps pass (F-09) with behavior tests per component.
4. Dependency section tidy (F-21) — move vite/plugin to devDependencies in its own commit with `npm ci` verification.
5. Regenerate root `schema.sql` dump after #20–#22 applied (F-25).

## Could not verify (and why)

- **Live DB state** for #14–#19, #12, buckets, cron schedule — unattended rules prohibit live SQL/access. Dec 2026 audit notes used where cited.
- **Edge-function deployment + PayMongo secrets** — no live access.
- **Clean-clone install** — `node_modules` present locally; `npm ci` from scratch not run (network/time). `npm ls` is clean and lockfile matches.
- **Visual rendering** of every page at every width in this run — prior browser E2E (pre-compaction sessions) covered Discover/Property/Account/Workspace flows; Phase 4 re-check was code-based plus test suite.

## Run log — commits created (all local, nothing pushed)

Safety point: tag + branch `backup-before-cleanup` at `fa88dd8`.

| Commit | What |
|---|---|
| `e4ca699` | docs: preserve QA report, mobile plan, qa-evidence (clean tree for safety point) |
| `145b97e` | Phase 0 feature inventory (`docs/feature-inventory.md`) |
| `98c5b8b` | Phase 1 report (this file, F-01–F-28) + `docs/decisions-needed.md` |
| `9e0a1be` | Phase 2 code fixes: dead `reload` state, unused catch bindings (lint 12 → 9 warnings) |
| `65b975b` | Phase 2 doc fixes: README setup/limitations, DEPLOY branch + migration count, DATA_DICTIONARY authority, stale inventory banner, supabase/README 12a/14a |
| `e21b1b9` | Phase 3: NEW inactive `expire_scheduler_setup.sql` + `docs/supabase-manual-checklist.md` (migration map, probes, pre-checks, verification queries) |
| (this commit) | Phase 4 final verification record |

**Phase 4 results:** `npm test` — 18 files, **116 passed**. `npm run lint` — **0 errors, 9 warnings** (6 exhaustive-deps, 3 react-refresh; see D-07). `npm run build` — **passes**. Browser smoke (existing sessions, no data written): Discover at 390px with map pins/feed rendering and no horizontal overflow; Owner Rooms page loads without error banner. Admin console has no live session in this environment — verified by code + unit tests only (marked unverified). No feature from the Phase 0 inventory regressed: Phase 2 touched only dead state, two catch bindings, and documentation.

**Push safety:** `master` is 14+ commits ahead of `origin/master` with no divergence (fast-forward). A normal `git push origin master` is safe **after** you rotate the CARTO key (F-01). Never push `--all`/`--mirror` — local `refs/t3/*` checkpoint refs contain key material and must stay local. Nothing was pushed or deployed in this run.
- **Whether checkpoint refs were ever pushed** — only local refs inspected; `origin` branches checked (`master` clean). Other remotes unknown.
