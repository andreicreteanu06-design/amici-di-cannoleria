# Amici di Cannoleria

Digital loyalty pilot for **Cannoleria Titulescu**, Bucharest. One location, mobile web for customers, wallet passes later. Not a multi-tenant SaaS.

Status: **Phase 7 – Supabase integration prepared, not yet run on a real project** (browser OTP, hosted test suites, setup guide: docs/SUPABASE-SETUP.md; the client's Supabase account does not exist yet), on top of Phase 6 (owner dashboard, docs/ADMIN.md), Phase 5 (staff dashboard, docs/STAFF.md) and Phase 4 customer registration and its security reviews. Phone OTP registration, the customer card with QR code, profile and marketing consent are tested with mocks and a local PostgreSQL. Real Supabase phone OTP, the SMS provider and the sign-up hook are not tested yet (no Supabase project configured). Legal texts are placeholders. The loyalty program stays in draft until the owner configures and approves its rules.

## Stack

Next.js 16 (App Router) · TypeScript (strict) · Tailwind CSS 4 · Supabase (PostgreSQL + Auth) · Zod · Vercel · GitHub

## Requirements

- Node.js 20.9 or newer (developed on Node 26)
- npm
- A Supabase project (EU region recommended for GDPR, e.g. Frankfurt)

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
| `SUPABASE_SECRET_KEY` | **server only** | Supabase → Project Settings → API Keys → Secret key |

Never prefix the secret key with `NEXT_PUBLIC_`, and never commit `.env.local`. On Vercel, set these in Project → Settings → Environment Variables.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (Turbopack) |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check, no output |
| `npm test` | Mocked auth tests + database tests on a throwaway local PostgreSQL 17 (no Docker, no Supabase account needed) |
| `npm run test:integration` | Real Supabase tests against the development project; fails, naming what is missing, until `.env.local` is filled ([docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md#10-integration-tests-against-amici-dev)) |

## Routes

| Route | Purpose | State |
| --- | --- | --- |
| `/` | Entry page | placeholder |
| `/inscriere` | Customer registration (name, mobile, optional email, consents) + SMS code | works, needs SMS provider |
| `/inscriere/gata` | Registration success | customer only |
| `/card/intrare` | Customer sign-in by SMS code | works, needs SMS provider |
| `/card` | Customer loyalty card with QR, balance, progress, rewards, history | customer only |
| `/card/profil` | Customer profile, marketing consent, consent history | customer only |
| `/termeni`, `/confidentialitate` | Program terms, privacy notice | placeholders, need approved text |
| `/login` | Employee sign-in | works |
| `/staff` | Staff dashboard (staff and owner): scan, find, stamp, reward, activity | protected, works (needs Supabase) |
| `/admin` | Owner dashboard: program, rewards, customers, employees, analytics | protected, works (needs Supabase) |
| `/api/health` | Liveness + "is Supabase configured" (never returns values) | works |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the structure and rules, [docs/AUTH.md](docs/AUTH.md) for employee sign-in, roles and creating employee accounts, [docs/STAFF.md](docs/STAFF.md) for the staff dashboard, [docs/CUSTOMER.md](docs/CUSTOMER.md) for customer registration, phone OTP, the card, QR tokens and the required Supabase/SMS configuration, [docs/GDPR.md](docs/GDPR.md) for personal data and consent, [docs/DATABASE.md](docs/DATABASE.md) for the schema, functions and security model, [docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md) for the step-by-step setup of a development project, and [docs/WALLET.md](docs/WALLET.md) for the Apple / Google Wallet plan (not built).

**Installable web app (PWA).** `src/app/manifest.ts` (starts at `/card`), provisional icons in `public/icons/` (made from the logo; replace with a square mark, see its README), and `public/sw.js`, which only shows `public/offline.html` when there is no network. It caches nothing else: no pages, data, sessions or QR codes, and there is no offline stamping. The worker registers in production builds only.

## Brand assets

The colors in `src/app/globals.css` are **provisional**, read from the public Cannoleria website. Still needed from the client: official color codes, fonts (or font names), the logo in vector format (SVG) including a version for dark backgrounds, and a square icon for the favicon.
