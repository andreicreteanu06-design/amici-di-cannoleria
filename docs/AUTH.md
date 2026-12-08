# Authentication and authorization

Employees sign in individually with email and password (Supabase Auth). Customers sign in separately with a phone OTP; that flow is described in [CUSTOMER.md](CUSTOMER.md). An Auth account alone grants nothing: rights come from an active `employees` row or an active, linked `customers` row.

## How a request is checked

| Layer | File | What it checks | Trust |
| --- | --- | --- | --- |
| Proxy | `src/proxy.ts` | Refreshes the session cookie; no valid session on `/staff*` or `/admin*` → 307 to `/login` | Optimistic only |
| Page guard | `src/lib/auth.ts` → `requireEmployee(roles)` | Verified JWT (`getClaims`) → `employees` row with that `auth_user_id` and `status = 'active'` → role allowed | Authoritative for pages |
| Database | ledger functions + RLS (see DATABASE.md) | `auth.uid()` from the JWT → active employee → role per function | Authoritative for data |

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
| 3. Status | `status` defaults to `active` | Checked in the database on every request (`private.is_employee()`), never taken from the token. |
| 4. First login | Employee: `/login` with the password handed over in person | One error message for any failure; a valid account without an active employee row is signed out. **No password-change screen yet**: the owner picks a strong password and hands it over privately; a "change password" page is still to be built. |
| 5. Deactivation | Owner: `/admin/angajati` → Dezactivează (or SQL `update public.employees set status = 'disabled' where id = '<employee id>';`) | Immediate: every page and ledger function rechecks the status (tested with a still-valid token). Optionally also Authentication → Users → the user → ban / delete, to stop sign-in attempts. Never delete the `employees` row: ledger rows reference it. |

```sql
-- step 2
insert into public.employees (auth_user_id, display_name, role)
values ('<user id from step 1>', 'Nume Prenume', 'staff');  -- or 'admin' for the owner

-- check
select e.id, e.display_name, e.role, e.status, u.email
from public.employees e join auth.users u on u.id = e.auth_user_id order by e.created_at;
```

Role changes (`staff` ↔ `admin`) are an `update public.employees set role = …` by the owner, also audited. The first account must be the owner's (`admin`); setup order: [SUPABASE-SETUP.md](SUPABASE-SETUP.md).

## Password reset (Phase 8A)

- **Employee:** `/login` → "Ai uitat parola?" → `/login/resetare`: the same answer for every address (no account enumeration) → Supabase sends the recovery email.
- **Owner for an employee:** `/admin/angajati` → "Trimite link pentru parolă nouă" (owner-only server action; the address comes from the database, not the browser).
- **Link:** `/auth/confirm?token_hash=…&type=recovery` (Route Handler) verifies the token on the server and always continues to `/login/parola-noua`; any other type, a missing or expired token → `/login?eroare=link`. No redirect target is read from the URL.
- **New password:** 10–72 characters, typed twice; Supabase `updateUser`. Then the account continues to `/staff` or `/admin` only if it is an active employee, otherwise it is signed out.
- **Needs the real project:** the "Reset Password" email template and custom SMTP ([SUPABASE-SETUP.md](SUPABASE-SETUP.md#5-configure-auth-before-any-sms-or-user)). Only mocked tests so far.

## Supabase project settings (required)

- **"Allow new users to sign up" must stay ON**, because customer phone OTP creates the Auth user on first sign-in (Phase 4). This replaces the Phase 3 advice to switch it off.
- **Enable the Before User Created hook** (Authentication → Hooks → Postgres → `private.hook_before_user_created`, migration 500). Since migration 600 it allows only phone sign-ups; every email, invite, OAuth, SSO, Web3 or anonymous sign-up is rejected with 403. Without the hook, anyone could create an email/password account; it would get no data (RLS), but it should not exist. Which flows call the hook: [CUSTOMER.md](CUSTOMER.md#which-account-creation-flows-call-the-sign-up-hook).
- Keep email confirmation on and anonymous sign-ins off.
- **CAPTCHA**: when it is switched on in Supabase it also applies to password sign-in, so `/login` needs the widget first ([SUPABASE-SETUP.md](SUPABASE-SETUP.md#8-captcha-only-after-the-widgets-exist)).
- Authentication → URL Configuration → Site URL = the deployed app URL.
- Consider a shorter JWT expiry (Settings → JWT, default 3600 s): signing out revokes the refresh token, but an already issued access token stays valid until it expires. Disabled employees are blocked regardless.

## Tests

| File | Kind | Environment |
| --- | --- | --- |
| `tests/unit/auth.mocked.test.ts` | **Mocked** Supabase client | Vitest, no network. Page guard, sign-in/sign-out actions, proxy redirects |
| `tests/db/authorization.test.ts` | Real PostgreSQL 17, **simulated** Supabase JWT claims | Function privileges, `search_path`, forged role claims, self-promotion, disabled employees |
| `tests/integration/supabase-auth.test.ts`, `owner-staff.test.ts`, `hosted-schema.test.ts` | **Real** Supabase Auth + PostgREST + catalog | Development project only. Listed as skipped in `npm test`; `npm run test:integration` fails until configured ([SUPABASE-SETUP.md](SUPABASE-SETUP.md#10-integration-tests-against-amici-dev)) |
| `tests/db/signup-hook.test.ts` | Real PostgreSQL 17 | Before User Created hook: phone sign-ups only |
| `tests/db/migrations.test.ts` | Real PostgreSQL 17 | Migration order, privileges, policies, and the employee provisioning guard (700) |

Customer authentication tests are listed in [CUSTOMER.md](CUSTOMER.md#tests).

```bash
npm test                                   # mocked + database tests
npm run test:integration                   # real Supabase (dev project); needs .env.local
```

The integration tests have not been run yet: no Supabase project is configured. Passing mocked tests does not prove the production setup works.
