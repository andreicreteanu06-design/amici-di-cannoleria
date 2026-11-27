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
- The secret key (`lib/supabase/admin.ts`) is never used for employee operations. The ledger functions need an employee session, so a request made with the secret key is refused (`not_authorized`).

Pages that read the session render behind `<Suspense>` (required by Cache Components): the prerendered shell contains only "Se încarcă…", and protected content is generated per request after the check.

## Creating employee accounts

There is no employee management screen yet (planned for the owner dashboard). Until then:

1. Supabase dashboard → Authentication → Users → **Add user → Create new user** (email + password, auto-confirm). This uses the Admin API, which does not run the sign-up hook. Do not use "Invite user": the hook rejects it.
   If it says the email already exists, do **not** link that existing user: someone else may have created it. Check it first.
2. SQL editor:
   ```sql
   insert into public.employees (auth_user_id, display_name, role)
   values ('<user id from step 1>', 'Nume Prenume', 'staff');  -- or 'admin' for the owner
   ```
3. To remove access: `update public.employees set status = 'disabled' where id = '<employee id>';`

## Supabase project settings (required)

- **"Allow new users to sign up" must stay ON**, because customer phone OTP creates the Auth user on first sign-in (Phase 4). This replaces the Phase 3 advice to switch it off.
- **Enable the Before User Created hook** (Authentication → Hooks → Postgres → `private.hook_before_user_created`, migration 500). Since migration 600 it allows only phone sign-ups; every email, invite, OAuth, SSO, Web3 or anonymous sign-up is rejected with 403. Without the hook, anyone could create an email/password account; it would get no data (RLS), but it should not exist. Which flows call the hook: [CUSTOMER.md](CUSTOMER.md#which-account-creation-flows-call-the-sign-up-hook).
- Keep email confirmation on and anonymous sign-ins off.
- Authentication → URL Configuration → Site URL = the deployed app URL.
- Consider a shorter JWT expiry (Settings → JWT, default 3600 s): signing out revokes the refresh token, but an already issued access token stays valid until it expires. Disabled employees are blocked regardless.

## Tests

| File | Kind | Environment |
| --- | --- | --- |
| `tests/unit/auth.mocked.test.ts` | **Mocked** Supabase client | Vitest, no network. Page guard, sign-in/sign-out actions, proxy redirects |
| `tests/db/authorization.test.ts` | Real PostgreSQL 17, **simulated** Supabase JWT claims | Function privileges, `search_path`, forged role claims, self-promotion, disabled employees |
| `tests/integration/supabase-auth.test.ts` | **Real** Supabase Auth + PostgREST | Skipped unless `SUPABASE_INTEGRATION=1` and `.env.local` is filled. Development project only |
| `tests/db/signup-hook.test.ts` | Real PostgreSQL 17 | Before User Created hook: phone sign-ups only |

Customer authentication tests are listed in [CUSTOMER.md](CUSTOMER.md#tests).

```bash
npm test                                   # mocked + database tests
SUPABASE_INTEGRATION=1 npm run test:integration   # real Supabase (dev project)
```

The integration tests have not been run yet: no Supabase project is configured. Passing mocked tests does not prove the production setup works.
