# Amici di Cannoleria

Digital loyalty pilot for **Cannoleria Titulescu**, Bucharest. One location, mobile web for customers, wallet passes later. Not a multi-tenant SaaS.

Status: **Phase 2 – database and security done.** Schema, RLS and ledger functions are tested; no UI, auth flow or wallet yet. The loyalty program stays in draft until the owner configures and approves its rules.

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
| `npm test` | Database tests on a throwaway local PostgreSQL 17 (no Docker, no Supabase account needed) |

## Routes (Phase 1)

| Route | Purpose | State |
| --- | --- | --- |
| `/` | Entry page | placeholder |
| `/card` | Customer registration and loyalty card | placeholder |
| `/staff` | Staff dashboard | placeholder |
| `/admin` | Owner dashboard | placeholder |
| `/api/health` | Liveness + "is Supabase configured" (never returns values) | works |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the structure and rules, and [docs/DATABASE.md](docs/DATABASE.md) for the schema, functions, security model and how to apply migrations to Supabase.

## Brand assets

The colors in `src/app/globals.css` are **provisional**, read from the public Cannoleria website. Still needed from the client: official color codes, fonts (or font names), the logo in vector format (SVG) including a version for dark backgrounds, and a square icon for the favicon.
