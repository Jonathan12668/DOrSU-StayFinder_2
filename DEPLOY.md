# Publishing DOrSU StayFinder (Vercel + Supabase)

The app is production-ready: `npm run build` passes, SPA rewrites and security
headers are in `vercel.json`, `.env` is gitignored, and no service-role key or
secret exists in frontend code.

## 1. Push the code to GitHub
From this folder:
```
git push -u origin master   # this repo's branch is `master`
```
(If no GitHub repo exists yet, create an empty repo on github.com, add it as
`origin`, then push. Never commit `.env`.)

## 2. Import into Vercel
1. vercel.com → **Add New → Project** → import the repo.
2. Framework preset: **Vite** (auto-detected). Build command `npm run build`,
   output directory `dist` — leave both as default.
3. Add environment variables (Settings → Environment Variables, Production):
   - `VITE_SUPABASE_URL` = your Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` = the publishable/anon key
   - `VITE_CARTO_API_KEY` = your CARTO basemap API key (from your CARTO
     account). The landing map's CARTO basemap requires it; without it the
     map falls back to OpenStreetMap tiles and shows a "Basemap key
     missing" diagnostic. Vite bakes env vars in at build time, so add the
     key **before** deploying (or redeploy after adding it). Locally, put
     it in `.env.local` (gitignored) — see `.env.example`.
4. **Deploy.**

## 3. Supabase side (one-time)
1. Run any not-yet-applied files from `supabase/` in the SQL Editor, in the
   order listed in `supabase/README.md` (currently through #22,
   `profile_redesign_migration.sql`, including unnumbered 12a/14a). See
   `docs/supabase-manual-checklist.md` for the exact order, pre-checks and
   verification queries. As of the December 2026 audit, #7 and #20–#22 were
   confirmed NOT applied and #14–#19 unverified — the homepage may show a
   friendly error until the read-permissions files are run. Most files are
   safe to re-run; `policies.sql` is not (run it once, only if missing).
2. Authentication → URL Configuration: add your production URL to
   **Redirect URLs**, e.g. `https://your-app.vercel.app/**`
   (keep `http://localhost:5173/**` for local dev).
3. Authentication → Sign In settings: **Confirm email = disabled** so
   registration activates a renter account immediately (per project spec).
4. First admin: in Table Editor → `profiles`, set your user's `role` to
   `admin`. Owners only become owners via admin-approved applications.

## 4. Verify after deploy
- Open the production URL: homepage loads **real listings** (not an error
  panel), search/filter area responds, map pins show the availability legend.
- The landing map shows the CARTO basemap (no black screen, no "API KEY
  REQUIRED" watermark, no "Basemap key missing" banner). If the banner
  appears, `VITE_CARTO_API_KEY` is missing in Vercel — add it and redeploy.
- As an owner: upload a property photo in Edit listing → Photos; it should
  appear in the property gallery.
- As a renter: report a listing/review from the property page; it appears
  under Admin → Reports.
- Suspend a test account (Admin → Users): with its existing session it
  should immediately lose API access (server-side enforcement, migration #16).
- Register a test renter, submit a reservation, cancel it from
  *My reservations*.
- Deep links like `/login` and `/property/<id>` load on refresh (SPA rewrite).
- If data is missing, check Vercel env vars match your Supabase project and
  the redirect URL above is saved.
