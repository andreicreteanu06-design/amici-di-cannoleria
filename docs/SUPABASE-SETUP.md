# Supabase development project: setup checklist

Order matters. Use a **separate development project**, never production. Nothing here has been run on a real project yet: every step marked _verify_ is a fact that only the real project can confirm. No credential is given here; each comes from the provider's own dashboard.

Sources: Supabase docs (rate limits, CAPTCHA, phone login, auth hooks), Vercel request-header docs, and the `supabase/auth` source (commit `0725a1d`, 25 Nov 2026) where the docs are silent. Details in [CUSTOMER.md](CUSTOMER.md#security-review-phase-41).

## 1. Create the project

- [ ] New Supabase project, **EU region** (e.g. Frankfurt), strong database password kept in a password manager.
- [ ] Project Settings → API Keys: note the URL, the **publishable** key (`sb_publishable_…`) and the **secret** key (`sb_secret_…`).
- [ ] Create `.env.local` from `.env.example` (never committed; `.gitignore` covers `.env*`). On Vercel, set the same names in Project → Settings → Environment Variables; the secret key **without** `NEXT_PUBLIC_`.

## 2. Apply the migrations

- [ ] Apply `supabase/migrations/*.sql` **in filename order** (100 → 900), each exactly once. Either SQL Editor (paste one file, run, next file) or the Supabase CLI (`supabase link`, then `supabase db push`); the CLI is not a project dependency.
- [ ] Do **not** run `tests/db/supabase-stub.sql` (it fakes Supabase for local tests). `supabase/seed.sql` is optional, fictional data for development only.
- [ ] Run the checks below in the SQL Editor. Hosted Supabase adds its own default privileges, which the local tests cannot reproduce, so this is the real check. Every query must return **no rows**:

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
```

- [ ] And this one must list exactly: `private.current_customer_id, private.is_admin, private.is_employee, public.admin_analytics, public.admin_customer_detail, public.admin_get_program, public.admin_list_customers, public.admin_list_employees, public.admin_list_redemptions, public.admin_list_rewards, public.admin_overview, public.admin_provision_employee, public.admin_save_program, public.admin_save_reward, public.admin_set_employee_status, public.admin_set_program_status, public.admin_set_reward_active, public.award_stamp, public.award_stamp_by_phone, public.calculate_stamp_balance, public.get_my_card, public.redeem_reward, public.register_customer, public.reverse_stamp_transaction, public.rotate_card_qr_token, public.set_marketing_consent, public.staff_card_preview, public.staff_find_customer, public.staff_recent_operations`:

```sql
select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private') and has_function_privilege('authenticated', p.oid, 'execute') order by 1;
```

If any check fails, stop and fix the privileges before going on (do not "fix" it by granting more).

## 3. Configure Auth (before any SMS or user)

- [ ] Authentication → URL Configuration: Site URL = the development app URL.
- [ ] **Allow new users to sign up: ON** (phone OTP creates the user on first sign-in).
- [ ] **Email provider: ON** (staff sign in with email + password), **email confirmation ON**.
- [ ] **Anonymous sign-ins: OFF**. No OAuth, SSO or Web3 provider enabled.
- [ ] **Hooks → Before User Created → Postgres → `private.hook_before_user_created`: ON.** After this, only phone sign-ups are accepted.
- [ ] Optional: shorter JWT expiry (default 3600 s); disabled employees are blocked by the database regardless.

## 4. Configure SMS

- [ ] Choose the SMS provider _[DE DECIS]_ (Supabase lists Twilio, Twilio Verify, MessageBird, Vonage, Textlocal). Check delivery and sender rules for Romanian mobiles, data location and DPA.
- [ ] In the provider's console: **allowed destination countries** = only the countries decided _[DE DECIS]_ (e.g. Romania, plus any you expect from tourists). This is the main defence against SMS pumping, because the app accepts any international number.
- [ ] In the provider's console: **spending limit / budget alert** and, if offered, fraud protection (e.g. Twilio Verify Fraud Guard). Amounts _[DE DECIS]_.
- [ ] Authentication → Sign In / Providers → Phone: enable, choose the provider, paste its credentials **here only** (never in the app, `.env*` or `NEXT_PUBLIC_*`).
- [ ] **Phone confirmation must be required** (SMS autoconfirm OFF). With autoconfirm a phone counts as verified without a code, and `register_customer` trusts that. _Verify the exact switch name in the dashboard._
- [ ] OTP: 6 digits; set a short expiry (e.g. 300 s). The Supabase phone page states a 1-hour default (it also mentions 60 s elsewhere): _verify_ the value shown in the dashboard.
- [ ] **Test phone numbers** (Phone provider settings), e.g. `40700000001=123456` and a second one: no SMS is sent, used by the integration tests.
- [ ] Authentication → Rate Limits. Documented defaults: SMS sent **30 per hour per project**; `/otp` once per **60 s per user**; sign-ups/sign-ins and `/verify` **30 per 5 min per IP**. Set values from expected sign-ups per hour _[DE DECIS]_. Read "IP caveat" below before relying on the per-IP ones.

### IP caveat (current architecture)

The app calls Supabase Auth from the Next.js server, so Supabase sees **Vercel's IP for every customer**: the per-IP limits are shared by all customers, and one abuser can use them up for everyone. Facts:
- Vercel sets `x-forwarded-for` / `x-real-ip` / `x-vercel-forwarded-for` to the client IP and says it overwrites `X-Forwarded-For` "to prevent IP spoofing" when behind a proxy; a custom forwarded IP needs Vercel Enterprise "trusted proxy". So on Vercel, with no other proxy in front, `x-real-ip` is the visitor IP.
- Supabase accepts an `Sb-Forwarded-For` header only with a **secret** key and only after "IP Address Forwarding" is enabled (Authentication → Rate Limits).
- In the Auth source, a request with admin credentials **skips CAPTCHA** (`internal/api/middleware.go`, `verifyCaptcha`). _Verify_ whether a hosted `sb_secret` key counts as admin there; if it does, sending OTP requests with the secret key would turn CAPTCHA off for them.

Recommended (not implemented, needs an owner decision): **send and verify the code from the browser** with the publishable key (`@supabase/ssr` browser client), then call the existing server action only for `register_customer`. Supabase then sees each visitor's real IP without trusting any header, CAPTCHA applies to every request, the 60 s per-user cooldown and per-IP limits work as designed, and no secret key is involved. Second choice: keep the server call and forward `x-real-ip` (never a client-supplied header) as `Sb-Forwarded-For` with the secret key, only after confirming the CAPTCHA point above. Until then, keep CAPTCHA and the SMS provider country/spend limits as the effective protection.

## 5. Configure CAPTCHA (only after the widgets exist)

**Do not switch CAPTCHA on yet.** In the Auth source it is checked on `/otp`, `/signup`, `/recover`, `/resend`, `/magiclink` and on `/token` for password sign-in, but not on `/verify`. So enabling it today would block **customer codes and employee login** (`/login` uses password sign-in). Order:

- [ ] Choose the provider _[DE DECIS]_: Cloudflare Turnstile or hCaptcha (both supported by Supabase).
- [ ] In the provider's console: create a site for the development domain (and `localhost` for local tests, per the provider's docs); note the **site key** (public) and **secret key** (goes only into Supabase).
- [ ] App work (not done): render the widget inside the phone form (`src/components/phone-flow.tsx`) **and** the staff login form (`src/app/login/login-form.tsx`), and pass the token to `signInWithPassword` in `src/lib/auth-actions.ts`. The phone flow already forwards `cf-turnstile-response` / `h-captcha-response` as `captchaToken`. The site key goes in a new `NEXT_PUBLIC_` variable; the secret never goes in the app.
- [ ] Test the widgets with CAPTCHA still off.
- [ ] Then: Authentication → Bot and Abuse Protection → **Enable CAPTCHA protection**, choose the provider, paste the **secret key**, save.
- [ ] Check sign-up, sign-in by code and staff login again. Integration tests need CAPTCHA off (or the provider's test keys) on the development project.

## 6. Create the owner account

- [ ] Authentication → Users → **Add user → Create new user**: the owner's email, a strong password from a password manager, auto-confirm. Not "Invite user" (the hook rejects invites). _Verify_ that this works with the hook ON; the Auth source shows the Admin API does not call the hook, and the dashboard docs do not say which API this button uses.
- [ ] If it reports that the email already exists: do not reuse that user; find out who created it.
- [ ] SQL Editor:
```sql
insert into public.employees (auth_user_id, display_name, role)
values ('<id of the user just created>', '<Nume Prenume>', 'admin');
```
  The insert is refused if the user has no email or is a customer (migration 700).
- [ ] Sign in at `/login`: you land on `/admin`.

## 7. Create the first employee

Same as step 6 with `role = 'staff'`, the employee's own email, and a password handed over in person (there is no password-change screen yet). Sign in at `/login` → `/staff`. Full procedure, deactivation included: [AUTH.md](AUTH.md#creating-employee-accounts).

## 8. Run the real integration tests

- [ ] `.env.local`: the three keys from step 1, `SUPABASE_INTEGRATION=1`, `SUPABASE_TEST_PHONE` / `SUPABASE_TEST_OTP` (and the optional `_2` pair) from the test phone numbers.
- [ ] CAPTCHA off on this project (or provider test keys).
- [ ] `SUPABASE_INTEGRATION=1 npm run test:integration`. It creates test users (deletes the staff ones) and leaves the test-phone customer in place (consents are append-only). Never run it against production.
- [ ] Record the result in `docs/CUSTOMER.md` ("Known limitations") before launch. Until then: **not tested on a real project**.
