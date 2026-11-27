# Architecture

## Scope

One restaurant location (Cannoleria Titulescu). No tenants, no location table. Customers use a mobile web page and, later, Apple/Google Wallet passes. No native app.

## Folder structure

```
src/
  app/                      Routes (Next.js App Router). UI and request handling only.
    page.tsx                Entry page
    login/                  Employee sign-in
    inscriere/              Customer registration (+ SMS code step); gata/ = success
    card/                   Customer card; intrare/ = customer sign-in, profil/ = profile and consent
    termeni/, confidentialitate/  Legal texts (placeholders until approved)
    staff/                  Staff dashboard (give stamps, redeem rewards), staff + owner
    admin/                  Owner dashboard (reports, staff, settings), owner only
    api/                    Route Handlers, for callers that are not our own pages
      health/route.ts       Liveness check
  components/               Shared presentational components (customer shell, phone flow form, card). No data access.
  proxy.ts                  Session refresh + optimistic redirects to /login or /card/intrare (see AUTH.md, CUSTOMER.md)
  lib/
    env.ts                  Zod-validated environment variables
    auth.ts                 getCurrentEmployee / requireEmployee: the employee guard
    auth-actions.ts         signIn / signOut Server Actions (employees)
    registration.ts         Phone normalization, registration validation, consent text versions
    card-view.ts            What the customer card shows, from database values only
    customer.ts             getCurrentCustomer / requireCustomer guard, card and consent queries
    customer-actions.ts     Phone OTP send/verify + registration, marketing consent, customer sign-out
    supabase/
      client.ts             Browser client (publishable key, RLS applies)
      server.ts             Server client acting as the signed-in user (RLS applies)
      admin.ts              Secret-key client, bypasses RLS, server-only
supabase/
  migrations/               SQL schema, RLS policies, ledger and customer functions, sign-up hook (see DATABASE.md)
  seed.sql                  Development-only data
tests/
  db/                       Database tests (Vitest + embedded PostgreSQL 17)
  unit/                     Pure unit tests and mocked Supabase tests
  integration/              Real Supabase tests, opt-in
docs/                       This file, AUTH.md, CUSTOMER.md, DATABASE.md, GDPR.md
public/brand/               Brand assets supplied by the client
```

Added in later phases, when there is real code for them:

- `src/lib/loyalty/` – server code that validates input with Zod and calls the ledger functions; no React.
- `src/lib/wallet/` – Apple Wallet and Google Wallet pass generation and updates.

## Rules

1. **Business logic lives in `lib/`, not in components.** Pages call `lib/` functions or Server Actions; components only render.
2. **Loyalty balances are never written by the client.** The browser can only read through RLS. Stamps and redemptions go through server code that validates input with Zod, checks the caller's role, then calls a Postgres function that does the change in one transaction.
3. **Balances are derived from an append-only transaction log**, not stored as an editable number. Corrections are new reversing transactions. The ledger functions identify the employee from their own Supabase session, so call them with `lib/supabase/server.ts`, never with the secret key.
4. **Secrets stay on the server.** Only `NEXT_PUBLIC_*` variables reach the browser. `lib/supabase/admin.ts` imports `server-only`, so importing it from client code fails the build (verified in Phase 1).
5. **Use the least-privileged client.** Prefer `server.ts` (user session + RLS). Use `admin.ts` only after the caller's identity and role have been checked, for operations RLS cannot express.
6. **Validate at every trust boundary with Zod**: form input, route handler bodies, query parameters, environment variables.
7. **No invented loyalty rules or integrations.** Rules (stamps per reward, minimum spend, expiry, rewards) come from the owner and are recorded before they are coded.

## Request flow (target, from the auth phase on)

```
Phone / tablet ──► Next.js on Vercel (fra1)
                     ├─ Server Components / Server Actions
                     │    ├─ Zod validation
                     │    ├─ role check (staff / admin)
                     │    └─ Supabase server client ──► Postgres function (RLS, one transaction)
                     └─ Route Handlers (/api/*) for wallet callbacks and health
Supabase (EU region): Postgres + Auth
```

## Phases

1. Foundation (done): project, structure, Supabase clients, env, docs.
2. Database (done): schema, migrations, RLS, ledger functions, tests. See DATABASE.md.
3. Staff authentication and roles (done in code, see AUTH.md).
4. Customer registration and web loyalty card (done in code, see CUSTOMER.md).
5. Staff screen: scan, stamp, redeem.
6. Owner dashboard.
7. Wallet passes.

## Notes

- Next.js 16 uses Turbopack (a bundler written in Rust) for builds. It is part of the framework; the project itself contains no Rust code.
- `cacheComponents` is enabled (create-next-app default). Routes that must run per request call `await connection()` or read request data.
