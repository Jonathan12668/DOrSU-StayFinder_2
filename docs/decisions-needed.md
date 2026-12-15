# Decisions needed — DOrSU StayFinder inspection follow-ups

Unattended-mode rule applied: for every item below the **most conservative option (keep, don't delete)** was chosen and the work continued. Nothing here blocks the app. Review in order; D-01 is the only one with meaningful size.

| ID | Item | Evidence | Conservative default taken | Recommendation |
|---|---|---|---|---|
| D-01 | Dead CSS (~150 classes) in `src/styles.css` + `discover-map.css` | Zero substring refs in `src/**`+`index.html` after excluding template-built classes (`status-*` etc.). Clusters: original design block (line 4, 17k chars), old account page, old owner pages, old property header. See inspection F-10. | **Kept everything.** Zero visual risk taken. | Approve a dedicated cleanup branch: remove per page-family, screenshot 390/768/1280 light+dark after each commit. Est. L. Safe once eyeballed. |
| D-02 | `supabaseConfigError` unused export (`src/lib/supabase.js:12`) | 1 ref (definition). All other "unused exports" are internal+tested. | Kept. | Delete in same cleanup as D-01 or keep as config surface. Either fine. |
| D-03 | Unreferenced asset `public/property-images/8c560e0c….jpg` (12 KB) | No code refs; only legacy listing doc. Sibling JPG is the live hero image. | Kept. | Delete when convenient (zero risk), or keep as legacy sample. |
| D-04 | `policies.sql` not re-runnable (F-04) | 30 plain CREATE POLICY, 0 DROP IF EXISTS. File may already be applied live — editing it is prohibited by migration-history rules. | Kept as-is; checklist warns to run once only. | Option A (recommended): leave it; fresh builds use root dump + ordered migrations anyway. Option B: new idempotent wrapper file duplicating policies with drop-first — creates a second source of truth; not recommended. |
| D-05 | Unreachable `refunded` statuses (reservation + payment enums) | No setter in app/SQL/edge functions (F-18). | Kept enum values (removing enum values is destructive/irreversible). | Keep. If refunds are planned, wire webhook `payment.refunded` handling later. |
| D-06 | Dependency sections: `typescript`, `vite`, `@vitejs/plugin-react` under `dependencies` (F-21) | Zero TS in `src/`; edge functions are Deno. Lockfile in sync. | Kept. | Move to devDependencies in one commit + `npm ci` check, only if you want textbook hygiene. No functional benefit. |
| D-07 | 6 `exhaustive-deps` lint warnings (F-09) | Patterns are load-on-mount/location-driven; adding deps risks fetch loops (Workspace load functions are re-created per render). | Kept behavior; warnings remain (0 errors). | Fix one component at a time only with a behavior test first. Low priority. |
| D-08 | Admin account **deletion** does not exist (suspend-only) | `AdminUsers.jsx` + `admin_set_user_status` RPC; self-guards both sides. (F-22) | Kept suspend-only (safer default). | If the original guide/spec requires delete: build a SECURITY DEFINER RPC or service-role edge function with confirm+reason+admin_logs, mirroring suspend. Needs its own design pass — do not rush. |
| D-09 | `docs/FEATURE_INVENTORY.md` (stale) + `docs/UI_AUDIT.md` etc. older docs | Inventory rows contradict current code (notifications/reviews shipped). | Kept files; added superseded banner to the old inventory. | Optionally delete old inventory in a docs-only commit after skim. Keeping costs nothing. |
| D-10 | Scheduler for `expire_unpaid_reservations()` + notification cleanup | No cron configured in repo (F-19). New inactive script created repo-side. | Created `supabase/expire_scheduler_setup.sql` **commented out** (does nothing). | Review, uncomment the two `cron.schedule` lines in SQL Editor when ready, enable pg_cron. See manual checklist §S. |

## Also awaiting you (not decisions — actions)

- Rotate CARTO key + recreate `.env.local` (F-01).
- Run SQL migrations in checklist order (F-02).
- Enable/comment-in scheduler (D-10), verify PayMongo deployment (F-20).
- Push `master` when ready (14 commits ahead; normal push only — never `--all`, see F-01/F-17).
