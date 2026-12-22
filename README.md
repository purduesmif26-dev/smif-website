# Purdue SMIF

The website for the Purdue Student Managed Investment Fund — <https://www.purduesmif.org>.

TanStack Start (React + Vite, SSR) on Vercel, with Supabase for live data.

## Running it locally

```bash
npm install
cp .env.example .env    # then fill in the values below
npm run dev             # http://localhost:8080
```

### Environment variables

The app reads these at build and request time. Without them, pages still render —
no route errors — but live quotes, performance, publications and the contact form
will not work. `/performance` and `/research` show a notice and answer 503, so
search engines keep their last good copy.

| Variable                        | Needed for                            | Where it comes from                                       |
| ------------------------------- | ------------------------------------- | --------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Browser-side Supabase client          | Supabase project settings                                 |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser-side Supabase client          | Supabase project settings (public by design)              |
| `SUPABASE_URL`                  | SSR / server functions                | Same value as the `VITE_` one                             |
| `SUPABASE_PUBLISHABLE_KEY`      | SSR / server functions                | Same value as the `VITE_` one                             |
| `SUPABASE_SERVICE_ROLE_KEY`     | Quote cache, fund stats, risk metrics | Supabase project settings — **server only, never expose** |
| `REFRESH_HOOK_SECRET`           | Gating the two cron webhooks          | Any high-entropy string; must match the pg_cron jobs      |
| `POLYGON_API_KEY`               | End-of-day prices                     | polygon.io                                                |
| `ALPHA_VANTAGE_API_KEY`         | S&P 500 benchmark, risk-free rate     | alphavantage.co                                           |
| `VITE_TURNSTILE_SITE_KEY`       | Optional contact-form bot check       | Cloudflare Turnstile (public site key)                    |
| `TURNSTILE_SECRET_KEY`          | Verifying the Turnstile token         | Cloudflare Turnstile, **server only**                     |

In production these live in the Vercel project's Environment Variables, not in
the repository. See `.env.example` for the annotated list.

## Scripts

| Command                    | What it does                                                     |
| -------------------------- | ---------------------------------------------------------------- |
| `npm run dev`              | Vite dev server                                                  |
| `npm run build`            | Production build (Nitro → Vercel Build Output API)               |
| `npm test`                 | Unit tests (Vitest)                                              |
| `npm run test:e2e`         | Boots a dev server, drives every page in Chromium, runs axe-core |
| `npm run lint`             | ESLint                                                           |
| `npm run format`           | Prettier                                                         |
| `npm run publish:research` | Post a PDF/deck to `/research` (see "Posting research" below)    |

`test:e2e` needs a Chromium. CI installs one with `npx playwright install chromium`.
If you already have a browser on disk, point at it:

```bash
PLAYWRIGHT_CHROMIUM_PATH=/path/to/chromium npm run test:e2e
```

## Where the content lives

Most of what you'd want to change is data, not components.

| What                                                      | File                                     | Notes                                                                                                       |
| --------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Roster: names, roles, emails, class years, bios, LinkedIn | `src/data/team.ts`                       | Grouped by board / sector team / FIM / PM / faculty                                                         |
| Member headshots                                          | `src/assets/team/*.webp`                 | Wired up in `PHOTO_BY_NAME` in `src/data/team.ts`                                                           |
| Portfolio positions: shares, cost basis, industry, beta   | `src/data/holdings.ts`                   | Refreshed each quarter against the custody statement. Live prices come from Supabase and overwrite the rest |
| Recruiting calendar                                       | `src/routes/recruiting.tsx` (`CALENDAR`) | Drives the countdown, the schema.org Events, and the `.ics` download                                        |
| Learn curriculum and downloads                            | `src/routes/learn.tsx`                   | Downloadable models live in `src/assets/`                                                                   |
| Page titles, descriptions, social cards                   | each route's `head()` + `src/lib/seo.ts` | `socialMeta()` builds the OG/Twitter block                                                                  |

Publications on `/research`, fund stats, quotes and performance history come from
Supabase, not from files.

### Adding a team member

1. Add them to the right group in `src/data/team.ts`.
2. Drop a square-ish headshot at `src/assets/team/<first-last>.webp` and register
   it in `PHOTO_BY_NAME`. Without one, the card falls back to initials.
3. Optionally add a bio to `BIO_BY_NAME` and a URL to `LINKEDIN_BY_NAME`.

Everything else follows automatically: the roster page, the per-member page at
`/team/<first-last>`, the sitemap entry and the `Person` structured data are all
derived from `memberDirectory`.

### Posting research

Everything on `/research` (The Macro Brief, pitch decks, equity research,
semester and annual reports) is a row in the Supabase `publications` table plus
a file in the `publications` storage bucket. One command does both:

```bash
npm run publish:research -- --category pitch --file ./NVDA-pitch.pdf \
  --title "NVIDIA (NVDA): The Inference Build-Out" --date 2026-11-04 \
  --ticker NVDA --sector "Information Technology" --position Long \
  --authors "Chris Andreou, Parth Dama" --description "One-sentence summary."
```

- `--category`: `macro`, `pitch`, `equity_research`, `semester`, or `annual`.
- `--date` is the publication date shown on the site. `--issue` numbers a Macro Brief.
- Pitch decks need `--ticker`; `--sector` and `--position` (`Long`/`Short`) are optional.
- Add `--dry-run` first to check the row without uploading anything.
- Needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in your environment or `.env`.
  The service-role key is admin access, so keep it on your own machine.

It appears on the site on the next page load; no redeploy. PDF is best for decks
(it previews in the browser); `.pptx`, `.docx` and `.xlsx` also work.

## Architecture notes worth knowing

- **Route loaders must not throw.** `/holdings` and `/research` used to return
  HTTP 500 whenever Supabase was unreachable, because a rejected loader takes the
  whole page down. Both now catch and fall back to static data. If you add a
  loader that fetches, degrade rather than throw — `npm run test:e2e` runs with no
  Supabase credentials specifically to catch this.
- **Motion is minimal and shared.** The only entrance animation is the home hero
  (`.animate-fade-up` and friends); everything else responds to the user.
  `.press`, `.hover-lift`, `.row-rail`, `.arrow-slide` and `.link-underline` live in
  `src/styles.css` and are gated behind `prefers-reduced-motion`.
- **Colour tokens are contrast-checked.** The palette is the SMIF house style.
  `--gold-deep` (Aged Gold) is only AA on pure White; it fails on Off White, so gold
  text must not sit on `bg-secondary`. If you change a surface or a text token,
  re-run `npm run test:e2e` — it fails on any new axe violation.
- **Data freshness is session-aware.** Prices come from Polygon end-of-day closes.
  Polygon has a session's bar out by the _next morning_ (not on the night of the close; inferred from job timestamps, not a documented time), so the jobs run at
  12:00 and 16:00 UTC (see `supabase/reschedule-crons.sql`); at 01:00 UTC they always
  got the session before the one that had just closed. `quote-refresh.server.ts` is
  the one refresh implementation (cron hook and visitor self-heal); it records the
  trading session in `quote_meta` and retries while the cache is behind the latest
  completed close. `/holdings` shows each data set's own close via `DataStatus`, and
  `src/lib/market-calendar.ts` (NYSE holidays through 2027) decides "behind" in
  sessions. Add the next year's holidays each January. A second price source was
  tried (Zacks, branch `claude/zacks-second-source`) and not merged: its closes were
  identical to Polygon's, and its SPY price did not match the real close.
- **One snapshot per page.** `useLiveBook` polls quotes, cash, risk metrics and ETF
  weights together and derives everything from them; don't fetch these separately in
  a component.
- **`src/routeTree.gen.ts` is generated.** Don't edit it.
- **Static assets are cached immutable only when they exist.** `npm run build` runs
  `scripts/patch-vercel-config.mjs` after `vite build`. Nitro's output marked every
  `/assets/*` response immutable for a year, including 404s for missing files; one
  such 404 got cached by Cloudflare in place of the site's only stylesheet. The
  patch moves the immutable header to Vercel's `hit` phase (files that exist),
  answers missing assets with an uncached 404, and lets header rules accumulate so
  static files also get the security headers. It fails the build if Nitro's output
  changes shape. `src/server.ts` also returns `no-store` for any `/assets/*` request
  that reaches the function.
- **Public server functions take no instructions from the caller.** `getLiveQuotes`
  refreshes only the symbols in `src/data/holdings.ts`, whatever the request says,
  and calls Polygon at most once every 5 minutes from the visitor path. The contact
  form accepts JSON from the site's own origins only and is throttled per email and
  per hour (optionally Turnstile too).
- **Cron hooks** (`/api/public/hooks/*`) accept POST only (anything else is a 405)
  and compare `x-refresh-secret` in constant time. To take the secret out of
  `cron.job`, run `supabase/move-hook-secret-to-vault.sql` by hand and rotate it.

## Deployment

Pushing to `main` triggers a Vercel production deploy. Pull requests get preview
deployments. CI (`.github/workflows/ci.yml`) installs from `bun.lock`
(`bun install --frozen-lockfile`) and runs typecheck, lint, unit tests, the
production build, and the browser + accessibility suite on every pull request.

After each push to `main` (once Vercel finishes) and once a day,
`.github/workflows/post-deploy.yml` runs `npm run check:assets -- <url>`: it requests every CSS and JS bundle the live
pages reference five times and fails on anything but a 200. The other suites run
against local servers and cannot see the CDN. Run it by hand from the Actions tab
(workflow_dispatch) after a Cloudflare purge.

Security headers live in `vite.config.ts`. The Content-Security-Policy ships as
`content-security-policy-report-only`: check the browser console for violations
over a few deploys, then rename it to `content-security-policy` to enforce it.
HSTS is sent with `includeSubDomains; preload`. Submitting the domain to
<https://hstspreload.org> is a separate manual step; do it only after confirming
every purduesmif.org subdomain serves HTTPS, because preload is hard to undo.
