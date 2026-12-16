# Supabase: setup, integration and launch

**Status (29 Nov 2026): prepared, not yet run on a real Supabase project.** The client's Supabase account does not exist yet. Everything below that touches Supabase itself is a procedure, not a result. Verified so far: the nine migrations, the database API and its security on a local PostgreSQL 17 with a Supabase stub (`tests/db`), and the app's decisions against a mocked Supabase (`tests/unit`). Not verified: real phone OTP, SMS delivery, the sign-up hook, rate limits, CAPTCHA, Supabase's own default privileges, and the app against a hosted project. Steps marked _verify_ can only be confirmed on the real project.

Sources: Supabase docs (rate limits, CAPTCHA, phone login, auth hooks, CLI), Vercel request-header docs, and the `supabase/auth` source (commit `0725a1d`, 25 Nov 2026) where the docs are silent. No credential is written here; each comes from the provider's own dashboard.

## 0. Decisions that need the client's approval

| Decision | Recommendation | Status |
| --- | --- | --- |
| Who owns the Supabase organization | The client's account (their email), with the developer invited as a member | waiting for the client's email |
| Region | Central EU (Frankfurt): closest to Bucharest, data stays in the EU, same region as Vercel `fra1` | _[DE DECIS]_ |
| Projects | Two: development and production. Never a temporary production project | _[DE DECIS]_ |
| Plan for production | A paid plan. On the free plan, projects pause after a period of inactivity and have no daily backups (_verify_ the current terms at sign-up) | _[DE DECIS]_ (cost) |
| SMS provider | One of those Supabase supports (Twilio, Twilio Verify, MessageBird, Vonage, Textlocal); compare delivery to Romanian mobiles, sender name rules, data location, DPA | _[DE DECIS]_ |
| Allowed SMS destination countries | Romania only at launch; add countries only on request. Main defence against SMS pumping | _[DE DECIS]_ |
| SMS spending cap and alerts | A monthly cap and an alert well below it, in the SMS provider's console | _[DE DECIS]_ (amounts) |
| Auth rate limits | Start from Supabase defaults (section 6), adjust after a week of real traffic | _[DE DECIS]_ |
| OTP code expiry | 300 seconds | _[DE DECIS]_ |
| CAPTCHA provider and timing | Cloudflare Turnstile or hCaptcha; switch on only after the widgets exist (section 8) | _[DE DECIS]_ |
| Monitoring | Weekly look at Auth logs and SMS spend in the first month | _[DE DECIS]_ (thresholds) |
| Test data on the development project | Integration tests leave fictional rows (the ledger is append-only) and leave the program paused | to confirm |
| Loyalty rules and rewards | Entered and approved by the owner in `/admin/program`; the program stays a draft until then | owner |

## 1. Projects and region

- [ ] In the client's Supabase organization: project **amici-dev** (development) and, only when development passes section 10, **amici-prod**. Same region for both (section 0).
- [ ] Database password: generated, stored in the client's password manager; needed only for the CLI and `SUPABASE_DB_URL`.
- [ ] Project Settings → API Keys: note the project URL, the **publishable** key (`sb_publishable_…`) and the **secret** key (`sb_secret_…`).

## 2. Environment variables

| Variable | Used by | Local development (`.env.local`) | Vercel Preview | Vercel Production | Sensitive |
| --- | --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | app (browser + server) | amici-dev URL | amici-dev URL | amici-prod URL | no (public) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | app (browser + server) | amici-dev publishable key | amici-dev publishable key | amici-prod publishable key | no (public, RLS protects the data) |
| `RECOVERY_PROOF_SECRET` | app (**server only**): signs the password-reset proof cookie | a random value of your own | its own random value | its own random value | **yes** |
| `SUPABASE_SECRET_KEY` | **integration tests only** (creating test users) | amici-dev secret key | **not set** | **not set** | **yes** |
| `SUPABASE_DB_URL` | integration test `hosted-schema` only | amici-dev connection string | not set | not set | **yes** |
| `SUPABASE_INTEGRATION`, `SUPABASE_TEST_PHONE`, `SUPABASE_TEST_OTP`, `SUPABASE_TEST_PHONE_2`, `SUPABASE_TEST_OTP_2` | integration tests only | see section 10 | not set | not set | no |

- The app never uses the secret key: there is no secret-key client in `src/` (the unused `lib/supabase/admin.ts` was removed in Phase 8B.2), and every operation runs with the signed-in user's session through the database functions. So production does not get the secret key at all.
- `RECOVERY_PROOF_SECRET`: at least 32 random characters, a different value per environment, never prefixed with `NEXT_PUBLIC_`. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Without it the staff password reset refuses every link (fails closed). Changing it only cancels resets in progress (they last 15 minutes). Details: [AUTH.md](AUTH.md#password-reset-phase-8a-hardened-in-high-03).
- `.env.local` is never committed (`.gitignore` covers `.env*`); `.env.example` has placeholders only.
- There is no local Supabase stack: local development talks to amici-dev; the local database tests use plain PostgreSQL with `tests/db/supabase-stub.sql`.
- The app checks the two public variables with Zod when a Supabase client is first needed (`src/lib/env.ts`), so a missing value fails with its name, not silently.

## 3. Apply the migrations

Apply each file exactly once, in this order (100 → 1500). No extension is needed (`gen_random_uuid()` is built in).

| File | Adds |
| --- | --- |
| `20261127000100_core_schema.sql` | tables, constraints, append-only ledger, config audit triggers |
| `20261127000200_ledger_functions.sql` | `award_stamp`, `redeem_reward`, `reverse_stamp_transaction`, balance |
| `20261127000300_rls_and_grants.sql` | RLS, revokes, the only grants |
| `20261127000400_customer_access.sql` | customer link to Auth, `register_customer`, own-row policies |
| `20261127000500_signup_hook.sql` | `private.hook_before_user_created` |
| `20261127000600_security_hardening.sql` | `get_my_card`, QR token column privilege, consent versions, phone-only hook; drops the customer read policies on cards, ledger and redemptions and the staff email allowlist from 500 |
| `20261127000700_employee_link_guard.sql` | guard on linking an Auth account to an employee |
| `20261128000800_staff_dashboard.sql` | staff preview, phone lookup, recent operations |
| `20261128000900_owner_dashboard.sql` | owner `admin_*` functions |
| `20261208001000_pre_pilot.sql` | QR rotation repeat guard, owner block/unblock and customer history, `my_customer_status` |
| `20261208001100_owner_reversal.sql` | transaction ids in the owner's customer profile (for reversals) |
| `20261209001200_staff_data_minimisation.sql` | staff no longer read the customer tables (owner only, own employee row for staff); check, limit (also under simultaneous calls) and audit for the phone lookup and the stamp by phone, refusals included; apply after the app (below) |
| `20261210001300_expiry_reversal_integrity.sql` | ledger order (`seq`, card lock on every insert); approved expiry rules: last visit, a pause does not count, annulment with no balance effect after an expiry; new table `program_state_changes`. Rewrites `stamp_transactions` once to add `seq` and `source` (a short lock on the table: apply outside opening hours). If it stops with `ledger_order_unresolved`, nothing was applied: the error lists the cards whose order the data cannot rebuild; do not edit the ledger, send the list to the developer |
| `20261211001400_password_session_guard.sql` | staff and owner rights only for a password session (`amr`): a recovery-link, magic-link or OTP session of an employee account is refused by every staff/owner function and policy; `current_user_is_active_employee()` for the password reset |
| `20261211001500_blocked_customer_marketing_withdrawal.sql` | a blocked customer can withdraw marketing consent with their own session (`withdraw_my_marketing_consent`, `my_marketing_consent`); `set_marketing_consent` and `register_customer` lock the customer row and recheck the status before writing consent; apply after 1400 and together with the app that ships with it |

**Deploy order for 1400:** apply the migration and deploy the app that ships with it together. Between the two, the staff password reset refuses every link (the new app needs `current_user_is_active_employee`, the old app reads the employee row, which 1400 hides from a recovery session); sign-in and the counter keep working. It fails closed either way.

**Deploy order for 1200:** deploy the app version that ships with this migration first, then apply the migration. That app reads both the old and the new answers of `staff_find_customer` and `award_stamp_by_phone` (an exception, or `{"error": code}`); an older app would show a refused phone stamp as awarded and try to open a card from a refused lookup.

Choose **one** method per project (the SQL Editor does not record migration history, so the CLI would try to apply the files again):

- **SQL Editor** (no tools needed): open each file, paste, run, next file. Runs as `postgres`, which must own the functions (section 4 checks it).
- **Supabase CLI** (not a project dependency; install it separately): `supabase login`, `supabase link --project-ref <ref>`, `supabase db push`. It applies `supabase/migrations` in filename order and records them. Never `db reset` a project with real data.

Never run `tests/db/supabase-stub.sql` on Supabase (it fakes Supabase for local tests). `supabase/seed.sql` is fictional data for development only.

## 4. Verify the database

Hosted Supabase adds its own roles and default privileges, which the local stub only imitates, so this is the real check. Either run the `hosted-schema` integration suite (section 10, needs `SUPABASE_DB_URL`; it runs these queries read-only), or paste these in the SQL Editor. Every query in the first block must return **no rows**:

```sql
-- functions anyone (PUBLIC) or anon can execute
select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private')
  and (has_function_privilege('anon', p.oid, 'execute')
       or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0));

-- table rights for anon, or anything beyond SELECT for authenticated
select grantee, table_schema, table_name, privilege_type from information_schema.role_table_grants
where grantee in ('anon', 'authenticated', 'PUBLIC') and table_schema in ('public', 'private')
  and not (grantee = 'authenticated' and privilege_type = 'SELECT' and table_schema = 'public');

-- the QR token column must not be readable by authenticated
select column_name from information_schema.column_privileges
where grantee = 'authenticated' and table_name = 'loyalty_cards' and column_name = 'qr_token';

-- tables without RLS
select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;

-- functions without a fixed search_path, or not owned by postgres
select n.nspname || '.' || p.proname, pg_get_userbyid(p.proowner) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private')
  and (not coalesce(p.proconfig, '{}') @> array['search_path=""'] or pg_get_userbyid(p.proowner) <> 'postgres');
```

This one must list exactly the 32 names in `AUTHENTICATED_API` in `tests/db/catalog.ts` (the ledger, customer, staff and owner functions and three RLS helpers):

```sql
select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private') and has_function_privilege('authenticated', p.oid, 'execute') order by 1;
```

If a check fails, stop and fix the privileges before going on. Never "fix" it by granting more.

## 5. Configure Auth (before any SMS or user)

- [ ] Authentication → URL Configuration: Site URL = the app URL of that project (dev: the Preview or local URL; prod: the production domain). Phone and password sign-in use no redirect URLs.
- [ ] **Allow new users to sign up: ON** (the first verified code creates the customer's Auth user).
- [ ] **Email provider: ON** (staff and owner sign in with email and password), email confirmation ON; staff accounts are created already confirmed (section 9).
- [ ] **Anonymous sign-ins: OFF**. No OAuth, SSO or Web3 provider.
- [ ] **Staff password reset** (Phase 8A, HIGH-03). Authentication → Emails → **Reset Password** template: make the link `{{ .SiteURL }}/auth/confirm#token_hash={{ .TokenHash }}&type=recovery` (with `#`, not `?`: the token stays out of server logs, and opening the link uses nothing up until the employee presses Continue; works when the email is opened on another device). Site URL must be the app's URL. _Verify_ the template variables in the dashboard.
- [ ] **Require current password when updating: ON** (Authentication → Sign In / Providers → Email; CLI `[auth.email] require_current_password = true`; Management API `security_update_password_require_current_password`; **off by default**). A normal password session must then give the current password to set a new one, also when it calls Supabase's API directly. It does **not** apply to a session that signed in with an OTP, a magic link or a recovery link, nor to an account that has no password yet, so it closes the "stolen signed-in session sets a new password" path for staff, not every direct call. The app's own reset does not need the old password. _Verify_ with `tests/integration/password-recovery.test.ts`.
- [ ] Email OTP expiration (Authentication → Sign In / Providers → Email, `MAILER_OTP_EXP`): **3600 s or less** (the server default is 86 400 s). It is how long a reset link stays usable; the app's own proof lasts 15 minutes after Continue.
- [ ] **Secure email change: ON** (default): an email change must be confirmed from both addresses, so a signed-in session cannot move the account to another inbox and then reset the password there.
- [ ] If the dashboard offers it, turn on the **"Password changed"** notification email (Authentication → Emails), so an employee learns of a change they did not make. _Verify_ the option on the project.
- [ ] Optional: **Secure password change** (`auth.email.secure_password_change`) asks for reauthentication only when the session is older than 24 hours; with the setting above it adds little.
- [ ] **Custom SMTP** (Authentication → Emails → SMTP) before real staff use the reset: Supabase's built-in sender is for testing and heavily rate-limited. Provider and sender address _[DE DECIS]_ by the client.
- [ ] **JWT expiry**: _check_ the value on the project (CLI `[auth] jwt_expiry`, default 3600 s; this repository has no `config.toml`). A password change or sign-out revokes refresh tokens, but access tokens already issued stay valid until they expire ([AUTH.md](AUTH.md#password-reset-phase-8a-hardened-in-high-03)). A shorter value shortens that window; decide it with the client. A disabled employee is refused by the database on the next call whatever the token says.
- [ ] _Check_ whether the project lets existing email users sign in with a magic link or email OTP (on by default with the Email provider). Since migration 1400 such a session gets no staff or owner rights; the setting only changes who can open a session at all.
- [ ] Do not ask staff to enrol MFA (TOTP) yet: the current rule refuses a session whose last step is an MFA factor until the rule is adapted ([AUTH.md](AUTH.md#password-reset-phase-8a-hardened-in-high-03)).

## 6. SMS and OTP

### Architecture (since Phase 7)

The browser sends and verifies the code itself, with the publishable key (`src/lib/phone-otp.ts`, called from `src/components/phone-flow.tsx`). Only after a successful verification does it call the server action `finishPhoneSignIn`, which reads the session from the cookie the verification set, validates every field again with Zod and calls `register_customer` (the database takes the verified phone from `auth.users`, never from the form).

Why: when the server sent the codes, Supabase saw the server's IP for every customer, so one abuser could use up the per-IP limits for everybody, and fixing that meant trusting a forwarded IP header sent with the secret key (which may also skip CAPTCHA). Now:

| | Server sends codes (before) | Browser sends codes (now) |
| --- | --- | --- |
| IP Supabase sees | the server's, shared by all customers | each visitor's own |
| Per-IP limits, 60 s per-phone cooldown | shared, easy to exhaust | work as designed |
| CAPTCHA | token relayed by the server | checked on every code request |
| Forwarded IP header | needed (`Sb-Forwarded-For` + secret key) | not used |
| Registration | server, session + database function | unchanged |
| New exposure | none | none: the publishable key already lets anyone ask Supabase for a code; our server adds no power to it |

Kept on the server: staff and owner password sign-in (`src/lib/auth-actions.ts`), because the role check runs right after it. Supabase sees the server's IP for those, so the per-IP sign-in limit is shared by the staff only (a handful of people): acceptable for the pilot.

### Configuration

- [ ] Provider console: **allowed destination countries** (section 0). This is the main defence against SMS pumping: the app accepts any number in international form.
- [ ] Provider console: **spending cap and alert**, and fraud protection if offered (e.g. Twilio Verify Fraud Guard).
- [ ] Authentication → Sign In / Providers → Phone: enable, choose the provider, paste its credentials **here only** (never in the app, `.env*` or `NEXT_PUBLIC_*`).
- [ ] **Phone confirmation required** (SMS autoconfirm OFF): with autoconfirm a phone counts as verified without a code, and `register_customer` trusts that. _Verify_ the exact switch name.
- [ ] OTP: 6 digits, expiry from section 0. The Supabase phone page states a 1-hour default (and 60 s elsewhere): _verify_ the value shown.
- [ ] **Test phone numbers** on amici-dev only (Phone provider settings), e.g. `40700000001=123456` and `40700000002=123456`: no SMS is sent; the integration tests use them. None on amici-prod.
- [ ] Authentication → Rate Limits. Documented defaults: SMS sent **30 per hour per project**; `/otp` once per **60 s per phone**; sign-ups/sign-ins and `/verify` **30 per 5 min per IP**. With the browser architecture the per-IP limits apply per visitor. Keep "IP Address Forwarding" OFF (not needed). Raise the project-wide SMS limit only if real sign-ups hit it.

## 7. Configure the sign-up hook

- [ ] Authentication → Hooks → **Before User Created** → type Postgres → function `private.hook_before_user_created` → enable.
- [ ] Effect: public self-sign-up is accepted **only for phone numbers**; email sign-ups and invites are refused. Accounts created with the Admin API (dashboard "Add user", the integration tests) are not affected, which is how staff accounts are made. _Verify_ that "Add user" still works with the hook on.
- [ ] The migration grants the function only to `supabase_auth_admin` (section 4 / `hosted-schema` checks it).

## 8. CAPTCHA (only after the widgets exist)

**Do not switch CAPTCHA on yet.** In the Auth source it is checked on `/otp` and on `/token` for password sign-in (not on `/verify`), so enabling it today would block **customer codes and staff login**. Order:

- [ ] Choose the provider (section 0). In its console: a site for the dev domain and `localhost`, and one for production; note the **site key** (public) and **secret** (goes only into Supabase).
- [ ] App work (not done): render the widget in the phone form (`src/components/phone-flow.tsx`; it already reads `cf-turnstile-response` / `h-captcha-response` and passes the token to `signInWithOtp` from the browser) and in the staff login form (`src/app/login/login-form.tsx`, passing the token to `signInWithPassword` in `src/lib/auth-actions.ts`). The site key goes in a new `NEXT_PUBLIC_` variable.
- [ ] Test the widgets with CAPTCHA still off.
- [ ] Then Authentication → Bot and Abuse Protection → **Enable CAPTCHA protection**, provider, secret, save. Check sign-up, sign-in by code and staff login again.
- [ ] Integration tests need CAPTCHA off on amici-dev, or the provider's test keys.
- [ ] The widget loads a script and a frame from the provider, which the Content-Security-Policy blocks today (`src/lib/csp.ts` allows only this site and the Supabase origin). Pages use `'strict-dynamic'`, so a host allowlist in `script-src` is **ignored** for scripts: load the provider's script with `next/script` and the request nonce (read it from the `content-security-policy` request header in a Server Component), and add the provider's hosts only to `frame-src` and `connect-src` as documented. Then run `npm run test:e2e`; it fails on any CSP violation.

## 9. Owner and employee accounts

Nothing turns an Auth account into staff automatically: an employee row is required, the role and active status are read from the database on every request, and the browser never sends a role.

- **Owner (first account, once per project):** Authentication → Users → **Add user → Create new user** (owner's email, strong password, auto-confirm; not "Invite user"). Then SQL Editor:
  ```sql
  insert into public.employees (auth_user_id, display_name, role)
  values ('<id of the user just created>', '<Nume Prenume>', 'admin');
  ```
  Refused if the account has no email or belongs to a customer (migration 700). Sign in at `/login` → `/admin`. If "Add user" says the email exists, do not reuse that user: find out who created it.
- **Employees:** the owner creates the Auth account the same way, then links it in `/admin/angajati` → "Adaugă un angajat" (email, display name, role); the password is handed over in person. Disable and re-enable there too; a disabled account is refused on its next action. **Warning:** disabling does not block the Supabase Auth account. Ban it the same day (Authentication → Users → the user → **Ban user**): otherwise the person can still sign in to Supabase and set a new Auth password through its API (with no rights in the app or the database). To re-enable, unban first. Full procedure: [AUTH.md](AUTH.md#creating-employee-accounts), [ADMIN.md](ADMIN.md#adding-an-employee).

## 10. Integration tests against amici-dev

| Suite | Needs (besides `SUPABASE_INTEGRATION=1`, URL, publishable key) | Covers | Leaves behind |
| --- | --- | --- | --- |
| `tests/integration/customer-otp.test.ts` | `SUPABASE_SECRET_KEY`, two test phones + codes | phone OTP as the browser does it, registration (idempotent), own card and QR only, no staff or owner functions, own status, change of own QR code only (repeat guard), consent and withdrawal, sign-out ends the session, hook refuses email/anonymous sign-up, two customers isolated | the two test-phone customers (consents are append-only); their QR codes change on each run |
| `tests/integration/supabase-auth.test.ts` | `SUPABASE_SECRET_KEY` | staff and owner password sign-in, wrong password, anonymous denied, staff vs owner rights, disabled employee refused, no self-promotion, no direct writes | nothing (deletes its users) |
| `tests/integration/owner-staff.test.ts` | `SUPABASE_SECRET_KEY` | program draft → rules → reward → approve and activate, staff kept out of owner functions, QR preview without token, two simultaneous stamps with one key, redemption and its log, disable/re-enable, employee linking, customer lookup without token, analytics for today, audit trail, owner QR change (old code refused, one a minute), block/unblock (reason, no stamps while blocked, balance kept, history), final cleanup check | "IT <run>" employees (disabled and banned), one test customer and its ledger; program left **paused** with test rules |
| `tests/integration/hosted-schema.test.ts` | `SUPABASE_DB_URL` | section 4 on the real roles: function rights, `search_path`, owner, RLS and policies, table grants, QR column, hook grant; migrations 100 → 1500 present (and, if applied with the CLI, recorded in file order) | nothing (read-only session) |
| `tests/integration/password-recovery.test.ts` | `SUPABASE_SECRET_KEY` | staff recovery token (from the Admin API `generateLink`, no email sent) → session → new password; old password refused, other sessions ended, token single-use, made-up token refused; the `amr` a recovery and a password session carry (the app's check relies on it); "Require current password when updating" ON (normal session refused without the current password, recovery session accepted); its documented limit (an account with no password sets one from an OTP session); disabled employee gets no staff rights, a ban stops the recovery link | nothing (deletes its two users) |

- [ ] amici-dev configured through section 9 (CAPTCHA off), migrations applied once.
- [ ] `.env.local` filled from section 2 with amici-dev values.
- [ ] On GitHub, the same suites run from the manual workflow `Hosted Supabase tests` with the `amici-dev` environment secrets ([GITHUB.md](GITHUB.md#3-hosted-test-secrets-amici-dev-environment)).
- [ ] `npm run test:integration`. Without the variables it **fails** and names what is missing (it never passes empty). In `npm test` the same suites show as skipped with the reason in their names.
- [ ] Expect 47 hosted tests: customer 10, staff/owner sign-in 9, owner and staff 13, database 7, password recovery 8 (one of them fails until "Require current password when updating" is ON: section 5). Every one needs the project; none is mocked.
- [ ] Never against amici-prod. Record the result and date in `docs/CUSTOMER.md` ("Known limitations"); until then the status line at the top stands.
- [ ] Before the owner configures the real program on amici-dev for demos, remember the test program values are fixtures: the owner replaces them in `/admin/program` (pause → back to draft → edit → approve).

## 11. Production

- [ ] Create amici-prod only after section 10 passes on amici-dev. Repeat sections 3–9 on it (no test phone numbers, no test data, no `seed.sql`).
- [ ] Vercel Production environment: only the two `NEXT_PUBLIC_` variables of amici-prod and `RECOVERY_PROOF_SECRET` (its own value, section 2). No secret key, no database URL. Preview environment keeps amici-dev (with its own `RECOVERY_PROOF_SECRET`).
- [ ] Vercel region `fra1`, same as the database.
- [ ] Content-Security-Policy: `connect-src` gets the Supabase origin from `NEXT_PUBLIC_SUPABASE_URL`, which Next.js writes into the build (proxy and `next.config.ts`), so set the variable before the build (a change needs a redeploy). Pages are rendered per request (CSP nonce), so check the Vercel function usage after launch. After deploy, check the response header names the amici-prod origin, and sign in once by SMS and once as staff with the browser console open: no CSP errors. Same check on amici-dev during section 10.
- [ ] Site URL = production domain. CAPTCHA on (section 8) before announcing sign-up publicly.
- [ ] Backups per the chosen plan; check that a restore is possible before launch.
- [ ] Keys: if a secret key ever leaks, create a new one in API Keys and revoke the old; the app is unaffected (it does not use it).
- [ ] Legal: Supabase and SMS provider DPAs signed by the client; privacy notice and program terms approved (they are placeholders in the app).
- [ ] The loyalty program stays a draft until the owner enters and approves the rules in `/admin/program`.

## 12. When the client's account is available: order of work

1. Client creates the organization and invites the developer; decisions from section 0 confirmed.
2. amici-dev in Frankfurt (section 1); `.env.local` (section 2).
3. Migrations (section 3), then the checks (section 4).
4. Auth (section 5), SMS provider with country and spend limits plus two test numbers (section 6), hook (section 7).
5. Owner account (section 9); first employee from `/admin/angajati`.
6. `npm run test:integration` (section 10); fix anything that fails; record the result.
7. Manual check in the browser against amici-dev: sign-up with a real phone (one SMS), staff scan and stamp, owner dashboard.
8. CAPTCHA widgets (code), then CAPTCHA on (section 8).
9. amici-prod (section 11).

No code change is expected for steps 1–7 beyond filling `.env.local`; step 8 needs the widget code.
