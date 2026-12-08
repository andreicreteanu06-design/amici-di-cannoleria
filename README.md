# Amici di Cannoleria

Digital loyalty pilot for **Cannoleria Titulescu**, Bucharest. One location, mobile web for customers, wallet passes later. Not a multi-tenant SaaS.

Status: **pre-pilot, not launched.** Phases 1–8B.1 are done in code and verified locally (PostgreSQL tests, mocked Supabase, browser checks): customer registration by SMS code, the digital card with QR code, the staff desk, the owner dashboard, QR code changes, customer block/unblock, staff password reset and an installable web app. **Supabase is not integrated yet**: the client's account does not exist, so real SMS codes, the sign-up hook, password emails and the hosted tests have never run ([docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md)). Legal texts are placeholders and the icons are provisional. The loyalty program stays a draft until the owner enters and approves its rules. History of the phases: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#phases).

## Stack

Next.js 16 (App Router) · TypeScript (strict) · Tailwind CSS 4 · Supabase (PostgreSQL + Auth) · Zod · Vercel · GitHub

## Requirements

- Node.js 20.9 or newer (developed on Node 26)
- npm
- A Supabase project for real use (not created yet; EU region, see docs/SUPABASE-SETUP.md). Without one the app builds, the public pages render, and `npm test` runs fully.

## Setup

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

The app builds and runs without Supabase credentials; `/api/health` then reports `"supabaseConfigured": false`. Code that needs a Supabase client throws a clear error naming the missing variables.

### Environment variables

| Variable | Exposure | Where to find it |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | public (browser) | Supabase → Project Settings → Data API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public (browser) | Supabase → Project Settings → API Keys → Publishable key |
| `SUPABASE_SECRET_KEY` | **integration tests only**, never on Vercel | Supabase → Project Settings → API Keys → Secret key |

The app itself uses only the two public variables; the secret key and the other test variables are listed in `.env.example` and [docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md#2-environment-variables). Never prefix the secret key with `NEXT_PUBLIC_`, and never commit `.env.local`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (Turbopack) |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check, no output |
| `npm test` | Unit, mocked-Supabase and database tests on a throwaway local PostgreSQL 17 (no Docker, no Supabase account needed); the hosted suites show as skipped |
| `npm run test:coverage` | `npm test` with V8 coverage of `src/`; report in `coverage/` (local only, see [docs/GITHUB.md](docs/GITHUB.md#4-coverage)) |
| `npm run test:e2e` | Production build, then Chromium tests of the public pages (`tests/e2e`): per-request CSP nonce on every page and zero CSP violations, client-side form errors, legal pages, manifest and service worker, 320px layout. No Supabase and no faked session. Needs `npx playwright install chromium` once (set `PLAYWRIGHT_BROWSERS_PATH` to keep the browser off a full system drive) |
| `npm run test:integration` | Real Supabase tests against the development project; fails, naming what is missing, until `.env.local` is filled ([docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md#10-integration-tests-against-amici-dev)) |

## Routes

| Route | Purpose | State |
| --- | --- | --- |
| `/` | Landing page for customers (sign-up and sign-in links) | works |
| `/inscriere` | Customer registration (name, mobile, optional email, consents) + SMS code | works, needs SMS provider |
| `/inscriere/gata` | Registration success | customer only |
| `/card/intrare` | Customer sign-in by SMS code | works, needs SMS provider |
| `/card` | Customer loyalty card with QR, balance, progress, rewards, history | customer only |
| `/card/profil` | Customer profile, marketing consent, consent history | customer only |
| `/card/suspendat` | Message for a blocked customer | works |
| `/termeni`, `/confidentialitate` | Program terms, privacy notice | placeholders, need approved text |
| `/login` | Employee sign-in | works (needs Supabase) |
| `/login/resetare`, `/login/parola-noua`, `/auth/confirm` | Staff password reset by email link | built, needs Supabase email setup |
| `/staff` | Staff desk (staff and owner): scan, find, stamp, reward, activity | protected, works (needs Supabase) |
| `/admin` | Owner dashboard: program, rewards, customers (block, new QR code), employees (password link), analytics | protected, works (needs Supabase) |
| `/api/health` | Liveness + "is Supabase configured" (never returns values) | works |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the structure and rules, [docs/AUTH.md](docs/AUTH.md) for employee sign-in, roles and creating employee accounts, [docs/STAFF.md](docs/STAFF.md) for the staff desk, [docs/ADMIN.md](docs/ADMIN.md) for the owner dashboard, [docs/CUSTOMER.md](docs/CUSTOMER.md) for customer registration, phone OTP, the card, QR tokens and the required Supabase/SMS configuration, [docs/GDPR.md](docs/GDPR.md) for personal data and consent, [docs/DATABASE.md](docs/DATABASE.md) for the schema, functions and security model, [docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md) for the step-by-step setup of a development project, [docs/WALLET.md](docs/WALLET.md) for the Apple / Google Wallet plan (not built), and [docs/GITHUB.md](docs/GITHUB.md) for CI, Dependabot and the repository settings.

**Installable web app (PWA).** `src/app/manifest.ts` (starts at `/card`), provisional icons in `public/icons/` and the favicon `src/app/icon.png` (made from the logo; replace with a square mark, see `public/icons/README.md`), and `public/sw.js`, which only shows `public/offline.html` when there is no network. It caches nothing else: no pages, data, sessions or QR codes, and there is no offline stamping. The worker registers in production builds only.

## Brand assets

The colors in `src/app/globals.css` are **provisional**, read from the public Cannoleria website. The display face (Bricolage Grotesque) is provisional too. Still needed from the client: official color codes, fonts (or font names), the logo in vector format (SVG) including a version for dark backgrounds, and a square mark for the favicon and app icons.
