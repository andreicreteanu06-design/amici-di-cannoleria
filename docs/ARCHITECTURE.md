# Architecture

## Scope

One restaurant location (Cannoleria Titulescu). No tenants, no location table. Customers use a mobile web page (installable as a PWA); Apple/Google Wallet passes are planned but not built ([WALLET.md](WALLET.md)). No native app. Not yet connected to a real Supabase project ([SUPABASE-SETUP.md](SUPABASE-SETUP.md)).

## Roles

| Role | Who | Signs in with | Can |
| --- | --- | --- | --- |
| **Client** (customer) | Anyone with a mobile number | Phone + SMS code (`/card/intrare`); account created at `/inscriere` | See their own card, QR code, balance, rewards and last 10 operations; change their QR code; manage marketing consent; sign out |
| **Staff** (`employees.role = 'staff'`) | Counter employees | Email + password (`/login`) | Scan or type a card code, find a customer by phone, give stamps, give rewards, see recent operations (`/staff`) |
| **Owner** (`employees.role = 'admin'`) | The owner | Email + password (`/login`) | Everything staff can, plus configure and approve the program, rewards, employees, customer profiles (block/unblock, new QR code), analytics (`/admin`) |

A Supabase Auth account alone grants nothing: an employee needs an active `employees` row, a customer needs an active `customers` row, and both are checked in the database on every request.

## Folder structure

```
src/
  app/                        Routes (App Router). UI and request handling only.
    page.tsx                  Public landing page (customers; no links to staff pages)
    inscriere/, card/         Customer registration, card, sign-in (intrare/), profile (profil/), suspended (suspendat/)
    login/                    Staff sign-in, password reset (resetare/), new password (parola-noua/)
    auth/confirm/             Password-recovery link: "Continuă" page; the token (in the #fragment) is verified only by that POST
    staff/                    Staff desk (staff + owner)
    admin/                    Owner dashboard (owner only)
    termeni/, confidentialitate/   Legal texts (placeholders until approved)
    api/health/route.ts       Liveness check
    manifest.ts, icon.png     PWA manifest and favicon (provisional icons)
  components/                 Presentational components (customer shell and card, phone flow, staff/, admin/). No data access.
  proxy.ts                    Session refresh + optimistic redirects (pages and actions check again)
  lib/
    env.ts                    Zod-validated public environment variables
    supabase/client.ts        Browser client (publishable key, RLS applies)
    supabase/server.ts        Server client acting as the signed-in user (RLS applies)
    auth.ts, auth-actions.ts  Employee guard, recovery-page guard; staff sign-in / sign-out
    password-actions.ts       Staff password reset (Supabase recovery email)
    phone-otp.ts              SMS code send/verify, run in the browser
    customer.ts, customer-actions.ts   Customer guard and queries; finish sign-in, consent, QR change, sign-out
    staff.ts, staff-actions.ts, staff-view.ts   Staff desk reads, actions, messages
    admin.ts, admin-actions.ts, admin-view.ts   Owner dashboard reads, actions, messages
    registration.ts, card-view.ts, qr-token.ts, ro.ts   Validation, card display, QR code parsing, Romanian plurals
supabase/
  migrations/                 SQL schema, RLS, functions (100 → 1400, see DATABASE.md)
  seed.sql                    Development-only data (draft program, no rules)
public/                       brand/ logo, icons/ (provisional PWA icons), sw.js + offline.html
tests/
  db/                         Database tests (Vitest + local PostgreSQL 17 with a Supabase stub)
  unit/                       Pure and mocked-Supabase tests
  integration/                Real hosted Supabase tests (fail loudly until configured)
docs/                         This file and AUTH, CUSTOMER, STAFF, ADMIN, DATABASE, GDPR, SUPABASE-SETUP, WALLET
```

## Rules

1. **Business logic lives in `lib/` and in database functions, not in components.** Pages call `lib/` functions or Server Actions; components only render.
2. **Loyalty balances are never written by the client.** Stamps, redemptions, reversals and every owner change go through a SECURITY DEFINER database function that checks the caller and does the change in one transaction.
3. **Balances are derived from an append-only ledger**, not stored. Corrections are new reversing rows.
4. **No secret key in the app.** Every request runs with the signed-in user's own session (`lib/supabase/server.ts`), so RLS and the functions' own checks always apply. The secret key is used only by the hosted integration tests. Only `NEXT_PUBLIC_*` variables reach the browser.
5. **Validate at every trust boundary with Zod**: forms, Server Action input, query parameters, environment variables.
6. **No invented loyalty rules or integrations.** Rules and rewards come from the owner, who approves them in `/admin/program`; the program stays a draft until then.

## Security mechanisms

| Mechanism | Where |
| --- | --- |
| Row Level Security on every table; SELECT-only policies for `authenticated`; nothing for `anon` | migrations 300, 400, 600 (checked by `tests/db/catalog.ts`) |
| All writes through SECURITY DEFINER functions with a fixed `search_path`, owned by `postgres`, granted explicitly | every migration; `tests/db/migrations.test.ts` |
| Role and active status read from the database on every call (`private.require_employee`, `private.current_customer_id`), never from the token; staff and owner rights also need a password session (`amr`, migration 1400) | migrations 200, 400 |
| QR token unreadable by API roles (column privilege); customers get only their own (`get_my_card`); rotation with a one-minute repeat guard | migrations 600, 1000 |
| Append-only ledger, redemptions, consents and audit log (triggers block update/delete) | migration 100 |
| Audit log for configuration, approvals, employee changes, customer views, blocks and QR changes | migrations 100, 200, 900, 1000 |
| Idempotency keys and row locks on stamps and redemptions | migration 200 |
| Phone-only public sign-up (Before User Created hook); employee link refuses customer and phone-only accounts | migrations 500, 600, 700 |
| Consent text versions decided by the database | migration 600 |
| SMS codes sent from the browser, so Supabase rate limits and CAPTCHA see each visitor | `lib/phone-otp.ts` |
| Server Actions re-check the session and role before any call; pages use guards; the proxy is only optimistic | `lib/*-actions.ts`, `lib/auth.ts`, `lib/customer.ts` |
| Security headers (nosniff, frame DENY, referrer policy, camera self only); service worker caches only the offline page | `next.config.ts`, `public/sw.js` |
| Content-Security-Policy, stage 2 (enforced). **Pages** (`proxy.ts`): a new 128-bit nonce per request; `script-src 'self' 'nonce-…' 'strict-dynamic'`, no `'unsafe-inline'` scripts, so an injected script without the nonce never runs; Next.js reads the nonce from the request's CSP header and puts it on its own scripts; every page renders per request (root layout `connection()`, `cacheComponents` off) and is sent `Cache-Control: private, no-store`, so a nonce is never reused. **Static files** (`next.config.ts`): no inline script at all; the one inline `<style>` of `public/offline.html` is allowed by its sha256 hash (computed from the file at build time), and its retry control is a plain link. Both: everything from this site only; `connect-src` adds only the Supabase origin from `NEXT_PUBLIC_SUPABASE_URL` (https origin); no `object`, no framing, forms and `<base>` to this site only; `'unsafe-eval'` and inline `<style>` in development only. Zod runs `jitless` in the browser so it never probes `eval` | `lib/csp.ts` (`tests/unit/csp.test.ts`), `proxy.ts` (`tests/unit/auth.mocked.test.ts`), `instrumentation-client.ts`, `tests/e2e/public.spec.ts` |

## Request flow

```
Phone / tablet ──► Next.js on Vercel (fra1)
                     ├─ Server Components / Server Actions
                     │    ├─ Zod validation
                     │    ├─ session + role check (lib/auth.ts, lib/customer.ts)
                     │    └─ Supabase server client (user session) ──► database function (RLS, checks, one transaction)
                     ├─ Browser: SMS code send/verify with the publishable key (lib/phone-otp.ts)
                     └─ Route Handlers: /api/health, /auth/confirm
Supabase (EU region): Postgres + Auth        (not yet created: the client's account)
```

## Phases

| Phase | Content | State |
| --- | --- | --- |
| 1 | Foundation: project, structure, Supabase clients, env, docs | done |
| 2 | Database: schema, ledger, RLS, tests (migrations 100–300) | done |
| 3 | Staff authentication and roles | done |
| 4, 4.1, 4.2 | Customer registration, card, consent; security hardening; employee provisioning guard (400–700) | done |
| 5 | Staff desk: scan, find by phone, stamp, reward, activity (800) | done |
| 6 | Owner dashboard: program, rewards, customers, employees, analytics (900) | done |
| — | Customer UI premium pass | done |
| 7A | Supabase preparation: browser SMS codes, hosted test suites, setup guide | done (not run on a real project) |
| 7C | Product readiness: journey tests, PWA, security headers, Wallet plan | done |
| 8A | QR change for customer and owner, landing page, customer block/unblock, staff password reset (1000) | done |
| 8B.1 | Consistency and accessibility: favicon, auth and legal pages, staff font, hover token | done |
| 8B.2 | Documentation and cleanup | done |
| 8B.3 | Hosted integration tests prepared for 8A, password recovery and migrations 100–1000 | done (not run on a real project) |
| 8B.4 | CSP stage 1 and browser tests of the public pages (Playwright) | done |
| 8B.5 | GitHub CI (local checks on every PR, hosted tests on demand), Dependabot, coverage script ([GITHUB.md](GITHUB.md)) | done (not run on GitHub: no remote yet) |
| 8B.7 | Owner reverses a stamp or reward from the customer profile; `admin_customer_detail` returns transaction ids (1100) | done |
| 8C | CSP stage 2: per-request nonce and `strict-dynamic` on every page; `cacheComponents` turned off (its prerendered shells cannot carry a nonce) | done |
| Audit fix | Independent audit HIGH-01/HIGH-02: staff read no customer tables, only their own employee row; stamp by phone checked, limited (also under simultaneous requests) and audited like the phone lookup; every phone lookup and stamp audited and counted, refusals included, errors returned as codes (1200) | done |
| Ledger integrity | Owner decisions D1–D3 (1300): which reversed operations count as a visit; a pause does not use up the expiry days; an operation older than the card's last expiry is annulled with no effect on the balance; ledger rows ordered by a number taken under the card lock and checked; each stamp keeps its source (QR, phone, unknown); stamps and rewards lock the live program, so a pause cannot pass one in progress | in review |
| next | Real Supabase: project, migrations, Auth, SMS, hosted tests | waiting for the client's account |
| later | Wallet passes, notifications, AI modules | not started |

All of the above is verified locally (PostgreSQL tests, mocked Supabase, browser checks), not on a real Supabase project.

## Notes

- Next.js 16 uses Turbopack for builds; read the bundled docs in `node_modules/next/dist/docs/` before using framework APIs (see AGENTS.md).
- `cacheComponents` is **off** since phase 8C: Next.js 16 documents Partial Prerendering (which `cacheComponents` turns on) as incompatible with a nonce CSP, and a test build confirmed it (static shells without the request nonce, Next.js scripts blocked). The root layout calls `await connection()`, so every page renders per request; `use cache` is not available. Turning `cacheComponents` back on breaks the page CSP: `tests/e2e/public.spec.ts` checks that every script carries the request nonce.
