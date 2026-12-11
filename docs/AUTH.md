# Authentication and authorization

Employees sign in individually with email and password (Supabase Auth). Customers sign in separately with a phone OTP; that flow is described in [CUSTOMER.md](CUSTOMER.md). An Auth account alone grants nothing: rights come from an active `employees` row or an active, linked `customers` row.

## How a request is checked

| Layer | File | What it checks | Trust |
| --- | --- | --- | --- |
| Proxy | `src/proxy.ts` | Refreshes the session cookie; no valid session on `/staff*` or `/admin*` → 307 to `/login` | Optimistic only |
| Page guard | `src/lib/auth.ts` → `requireEmployee(roles)` | Verified JWT (`getClaims`) → current sign-in is a password (`amr`, `isPasswordSession`) → `employees` row with that `auth_user_id` and `status = 'active'` → role allowed | Authoritative for pages |
| Database | ledger functions + RLS (see DATABASE.md) | `auth.uid()` from the JWT → current sign-in is a password (`private.is_password_session`, migration 1400) → active employee → role per function | Authoritative for data |

- **Role and status are read from `public.employees` on every request.** Roles or flags inside the token (`app_metadata`, custom claims) are ignored.
- **Disabling an employee takes effect on the next request**, even if their token has not expired: both the page guard and the database check `status = 'active'`.
- Staff opening `/admin` are redirected to `/staff`. Signed-in users with no active employee row are redirected to `/login`.
- `/login` uses one error message for bad input and bad credentials, so it does not reveal which emails have accounts. A valid account that is not an active employee is signed out again.
- Future Server Actions must call `requireEmployee()` themselves: Proxy matchers and page guards do not protect them. The ledger functions check the caller again in the database.
- The app has no secret-key client (the unused `lib/supabase/admin.ts` was removed in Phase 8B.2). The ledger functions need an employee session, so a request made with the secret key is refused (`not_authorized`).

Pages that read the session render behind `<Suspense>` (required by Cache Components): the prerendered shell contains only "Se încarcă…", and protected content is generated per request after the check.

## Creating employee accounts

Since Phase 6 step 2 is done from the owner dashboard (`/admin/angajati`, function `admin_provision_employee`, see ADMIN.md): the owner creates the Auth account in Supabase, then links it to a role there. The SQL below still works and is how the very first owner account is created. Nothing turns an Auth account into an employee automatically: there is no trigger on `auth.users`, API roles cannot write `employees` (tested), and the sign-up hook is not part of this protection.

| Step | Who / where | What makes it safe |
| --- | --- | --- |
| 1. Auth account | Owner: Authentication → Users → **Add user → Create new user** (email, strong password, auto-confirm) | Admin API: no public path. Not "Invite user" (the hook rejects it). If the email already exists, do **not** reuse that user: someone else may have created it; check it first. |
| 2. Employee row and role | Owner: SQL Editor (below), `role` = `staff` or `admin` | Only the database owner / secret key can insert. Migration 700 refuses a user without email or one that is a customer, so a pasted customer id cannot become staff. Audited (`employees_audit`). |
| 3. Status | `status` defaults to `active` | Checked in the database on every request (`private.is_employee()`), never taken from the token, and only for a session signed in with a password (migration 1400, below). |
| 4. First login | Employee: `/login` with the password handed over in person | One error message for any failure; a valid account without an active employee row is signed out. The owner picks a strong password and hands it over privately; the employee can replace it with a reset link (below). |
| 5. Deactivation | Owner: `/admin/angajati` → Dezactivează (or SQL `update public.employees set status = 'disabled' where id = '<employee id>';`) | Immediate: every page and ledger function rechecks the status (tested with a still-valid token). **Warning: disabling does not block the Supabase Auth account.** The app and the database refuse a disabled employee everywhere, password reset included, but until the Auth user is banned the person can still sign in to Supabase and set a new Auth password through Supabase's API (recovery email, `PUT /auth/v1/user`). Ban it the same day: Authentication → Users → the user → **Ban user** (the app cannot: it has no secret key). To re-enable someone, unban first, then Reactivează. Never delete the `employees` row: ledger rows reference it. |

```sql
-- step 2
insert into public.employees (auth_user_id, display_name, role)
values ('<user id from step 1>', 'Nume Prenume', 'staff');  -- or 'admin' for the owner

-- check
select e.id, e.display_name, e.role, e.status, u.email
from public.employees e join auth.users u on u.id = e.auth_user_id order by e.created_at;
```

Role changes (`staff` ↔ `admin`) are an `update public.employees set role = …` by the owner, also audited. The first account must be the owner's (`admin`); setup order: [SUPABASE-SETUP.md](SUPABASE-SETUP.md).

## Password reset (Phase 8A, hardened in HIGH-03)

- **Employee:** `/login` → "Ai uitat parola?" → `/login/resetare`: the same answer for every address (no account enumeration) → Supabase sends the recovery email.
- **Owner for an employee:** `/admin/angajati` → "Trimite link pentru parolă nouă": owner only, **active employees only**, and the address is read from the database, never from the browser.
- **Link:** `/auth/confirm#token_hash=…&type=recovery`. The token is in the URL fragment, which a browser never sends: it is not in server, proxy or Vercel logs, not in a `Referer`, not in a cache key. Opening the link verifies nothing, so a mail scanner that opens it (Supabase docs, "Email prefetching") uses nothing up: the page only shows **Continuă**. As soon as the page runs, it reads the token once and removes it from the address bar and the history; pressing Continue sends it in a POST (Server Action `confirmRecovery`). Next.js compares a Server Action's `Origin` header with the app's host and refuses a mismatch; a request **without** `Origin` (a hand-made request, a very old browser) is let through with a logged warning, so the action does not rely on that check: it acts only on a valid one-time token. Supabase verifies it (single use, expiry, rate limits) and sets its session cookies; the app then sets its recovery proof and continues to `/login/parola-noua`. Any failure → `/login?eroare=link`. No redirect target is ever read from the request.
- **Recovery proof** (`src/lib/recovery-proof.ts`): cookie `amici_recovery` = HMAC-SHA256, keyed with the server-only `RECOVERY_PROOF_SECRET`, over the user (`sub`), the Supabase session (`session_id`) and an expiry 15 minutes ahead. `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Max-Age` 900, `Path=/`. Set only by that POST and only for an active employee; a page script cannot read or replace it, a browser cannot make or edit a valid one, and it is worthless with any other session. Without the secret (or with one under 32 characters) no proof is issued: the reset fails closed. Changing the secret only cancels resets in progress.
- **Who may set a new password** (`hasRecoveryAccess` in `src/lib/auth.ts`, checked by the page **and again by the action**): a verified JWT (`getClaims`) with `sub` and `session_id`; an `amr` entry `otp` or `recovery` at most 15 minutes old; the proof cookie for that same `sub` and `session_id`; an active employee account, asked through `public.current_user_is_active_employee()`, which answers only true or false for the caller. `amr` alone proves nothing: Supabase records a verified recovery link as `otp` (auth source, `internal/api/verify.go`), exactly like a customer's SMS code or an email magic link; its docs also list `recovery`, so both values are accepted. A normal password session (`amr` = `password`) never passes, with or without a cookie.
- **A recovery session is only for the new password** (HIGH-03, H-1). After Continue, Supabase has opened a full session. Staff and owner access needs a session whose **current** sign-in is a password: the most recent `amr` entry must be `password` (`isPasswordSession` in `src/lib/auth.ts` for every page and Server Action through `getCurrentEmployee`; `private.is_password_session()` in `require_employee`, `is_employee`, `is_admin` and the employee's own row, migration 1400, for every staff and owner function and table, also when PostgREST is called directly). A session from a recovery link, a magic link or an OTP, or a token without a valid `amr`, gets only `/login/parola-noua` (while the proof lasts) and `/login`. Staff and owner sign in only with a password, so their normal sign-in is unchanged; customers (SMS code, `amr` `otp`) never go through these checks.
- **MFA/TOTP for staff is not supported yet.** The rule accepts only a session whose most recent `amr` entry is `password`. Supabase records a completed MFA challenge (`totp`, `mfa/phone`, `mfa/webauthn`) on the same session with a later timestamp (auth source, `internal/api/token.go`, `updateMFASessionAndClaims`), so a staff session that completes one loses staff access until the next password sign-in (fails closed). Offering MFA to staff needs the rule changed in both places, `isPasswordSession` and `private.is_password_session()` (in a new migration), for example to accept a password sign-in followed by a verified factor at `aal2`, with its own tests. A token refresh does not change `amr`.
- **New password:** those checks first, then 10–72 characters typed twice, then Supabase `updateUser`. On success: the proof is removed, the session is signed out everywhere (`signOut`, global) and the page says "Parola a fost schimbată. Intră cu parola nouă." (`/login?parola=schimbata`). If Supabase cannot be reached for that sign-out, the app logs it and signs this browser out locally (`signOut({ scope: "local" })` drops the session cookies before it calls Supabase); the password stays changed.
- **What a password change ends, and what it does not.** Supabase revokes the **refresh tokens** of every other session when the password changes (`LogoutAllExceptMe`) and the global sign-out revokes this one, so no session can be renewed. **Access tokens already issued stay valid until they expire** (`exp`, the project's JWT expiry, default 3600 s): the app verifies them locally (`getClaims` with asymmetric signing keys does not ask Supabase) and PostgREST checks only the signature, so a copied access token keeps working until then. Only Supabase Auth endpoints (`/auth/v1/user`) refuse a revoked session. A shorter JWT expiry shortens this window ([SUPABASE-SETUP.md](SUPABASE-SETUP.md#5-configure-auth-before-any-sms-or-user)). On an error the form stays with a message (too simple, same as the old one, too many attempts, or a generic one) and never continues to `/staff` or `/admin`.
- **Direct calls to Supabase.** The checks above cover the app's own pages and actions. A session token can also call Supabase's API directly (`PUT /auth/v1/user`), where only the project setting **"Require current password when updating"** (`auth.email.require_current_password`, [SUPABASE-SETUP.md](SUPABASE-SETUP.md#5-configure-auth-before-any-sms-or-user)) asks a normal session for the current password. Its limits, from the auth source (`internal/api/user.go`): a session that signed in with an OTP, a magic link or a recovery link does not need it, and neither does an account that has no password yet (a customer who signs in by SMS can give their account a first password). It does not stop a disabled employee's own recovery link either: ban the Auth user when disabling (table above).
- **Needs the real project:** the email template and SMTP, the settings above, the JWT signing keys and expiry, and the hosted tests (`tests/integration/password-recovery.test.ts`, not run yet).

## Supabase project settings (required)

- **"Allow new users to sign up" must stay ON**, because customer phone OTP creates the Auth user on first sign-in (Phase 4). This replaces the Phase 3 advice to switch it off.
- **Enable the Before User Created hook** (Authentication → Hooks → Postgres → `private.hook_before_user_created`, migration 500). Since migration 600 it allows only phone sign-ups; every email, invite, OAuth, SSO, Web3 or anonymous sign-up is rejected with 403. Without the hook, anyone could create an email/password account; it would get no data (RLS), but it should not exist. Which flows call the hook: [CUSTOMER.md](CUSTOMER.md#which-account-creation-flows-call-the-sign-up-hook).
- Keep email confirmation on and anonymous sign-ins off.
- **CAPTCHA**: when it is switched on in Supabase it also applies to password sign-in, so `/login` needs the widget first ([SUPABASE-SETUP.md](SUPABASE-SETUP.md#8-captcha-only-after-the-widgets-exist)).
- Authentication → URL Configuration → Site URL = the deployed app URL.
- **Staff password reset** (HIGH-03): Reset Password template with the `#token_hash=` link, **"Require current password when updating" ON**, email OTP expiry ≤ 3600 s, secure email change ON, and the server-only `RECOVERY_PROOF_SECRET` set in every environment ([SUPABASE-SETUP.md](SUPABASE-SETUP.md#5-configure-auth-before-any-sms-or-user)). Without the secret every reset link is refused.
- **JWT expiry** (CLI `[auth] jwt_expiry`, default 3600 s, maximum 604 800 s; this repository has no `config.toml`, so _check_ the value on each project): signing out or changing the password revokes refresh tokens, but an already issued access token stays valid until it expires (see "What a password change ends" above). A shorter value shortens that window at the cost of more token refreshes; decide it with the client, nothing here changes it. Disabled employees are blocked by the database regardless.

## Tests

| File | Kind | Environment |
| --- | --- | --- |
| `tests/unit/auth.mocked.test.ts` | **Mocked** Supabase client | Vitest, no network. Page guard, sign-in/sign-out actions, proxy redirects |
| `tests/unit/employee-session.mocked.test.ts` | **Mocked** Supabase client | Every staff/owner page guard and Server Action, called directly, refused to OTP, magic-link, recovery sessions and to a missing or malformed `amr` (also when the database would answer); a password session passes |
| `tests/db/password-session.test.ts` | Real PostgreSQL 17, JWT claims shaped like Supabase's | Migration 1400: staff/owner functions, policies and the own employee row refused to the same sessions, including a password entry older than the current OTP; customers' SMS sessions unchanged; the recovery check answers only a boolean |
| `tests/unit/password.mocked.test.ts`, `tests/unit/recovery-proof.test.ts` | **Mocked** Supabase client and cookie jar; real HMAC | Password reset: Continue POST only, the proof cookie (absent, altered, expired, other user or session), stale or non-recovery `amr`, disabled or missing employee, Supabase errors, owner-sent links |
| `tests/db/authorization.test.ts` | Real PostgreSQL 17, **simulated** Supabase JWT claims | Function privileges, `search_path`, forged role claims, self-promotion, disabled employees |
| `tests/integration/supabase-auth.test.ts`, `owner-staff.test.ts`, `hosted-schema.test.ts`, `password-recovery.test.ts` | **Real** Supabase Auth + PostgREST + catalog | Development project only. Listed as skipped in `npm test`; `npm run test:integration` fails until configured ([SUPABASE-SETUP.md](SUPABASE-SETUP.md#10-integration-tests-against-amici-dev)) |
| `tests/db/signup-hook.test.ts` | Real PostgreSQL 17 | Before User Created hook: phone sign-ups only |
| `tests/db/migrations.test.ts` | Real PostgreSQL 17 | Migration order, privileges, policies, and the employee provisioning guard (700) |

Customer authentication tests are listed in [CUSTOMER.md](CUSTOMER.md#tests).

```bash
npm test                                   # mocked + database tests
npm run test:integration                   # real Supabase (dev project); needs .env.local
```

The integration tests have not been run yet: no Supabase project is configured. Passing mocked tests does not prove the production setup works.
