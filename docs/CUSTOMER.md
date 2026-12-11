# Customer registration and digital card

Customers join with their name and mobile number, prove the number is theirs with an SMS code (Supabase phone OTP), and get a web loyalty card with a QR code. Customer accounts are completely separate from employee accounts.

## Screens

| Route | Screen | Access |
| --- | --- | --- |
| `/inscriere` | Registration: name, mobile, optional email, terms + privacy notice (required), marketing (optional, unchecked) → SMS code step | public (in-store QR / direct link) |
| `/card/intrare` | Sign-in for existing customers: mobile → SMS code step | public |
| `/inscriere/gata` | Registration success | signed-in customer |
| `/card` | Card: QR, card number, balance, progress, rewards, last 10 movements | signed-in customer |
| `/card/profil` | Profile data, marketing consent on/off, consent history, data rights contact, sign-out | signed-in customer |
| `/card/suspendat` | „Cardul tău este suspendat”, the current marketing choice and, only when it is granted, „Nu mai vreau oferte și noutăți” (withdrawal only), sign-out. No card, balance, history, consent history or contact address | signed-in **blocked** customer (see "Customer and card states") |
| `/termeni`, `/confidentialitate` | Legal texts: **placeholders** until the owner / legal advisor approves them | public |

## Flow

```
BROWSER (publishable key, lib/phone-otp.ts)                         SERVER (finishPhoneSignIn)
/inscriere ──form── Zod + normalizePhone ──► signInWithOtp(phone, shouldCreateUser, captchaToken)
                                                   │ SMS (provider configured in Supabase)
           ◄── "Dacă numărul este corect, vei primi..." (same text for every number)
code step ── verifyOtp(phone, code, 'sms') ──► Supabase session cookie
                                  └─► finishPhoneSignIn: session required, Zod again,
                                      rpc register_customer(name, email, terms=true, versions from server, marketing)
                                       ├─ phone taken from auth.users (phone_confirmed_at must be set)
                                       ├─ creates or links the customer, creates the active card
                                       └─ records consents ──► redirect /inscriere/gata
/card/intrare ──► same two steps without the profile fields ──► /card, or /inscriere if there is no card yet
```

- Why the browser sends the code: Supabase then sees each visitor's own IP, so its per-IP limits and CAPTCHA work per customer, with no forwarded header and no secret key (trade-offs: [SUPABASE-SETUP.md](SUPABASE-SETUP.md#6-sms-and-otp)).
- The form is validated in the browser before any code is sent and again on the server before registering (`src/lib/registration.ts`); only the listed fields are read. Consent text versions are decided by the database (`private.consent_text_versions`): `register_customer` and `set_marketing_consent` refuse any other version (`consent_version_mismatch`), including from callers that skip the app. The app sends `CONSENT_VERSIONS`, which a test keeps equal to the database values.
- **No account enumeration before verification.** Sending a code gives the same answer for every number (sign-in also uses `shouldCreateUser: true`). Only after a correct code does the user learn whether a card exists, and by then they have proved they own the number.
- **Email already used by another customer.** Registration succeeds without the email (`email_saved: false`, the success page says the email was not saved). It never says the address belongs to someone, so a verified phone cannot be used to test emails. The once-per-phone signal (saved or not) remains, because emails are unique.
- **Duplicates.** `phone_e164` is unique and `customers.auth_user_id` is unique. Registering again with the same phone returns the existing customer and card (`created: false`); an existing customer row with that phone and no account (e.g. created by staff) is linked instead of duplicated. Concurrent calls are serialized with an advisory lock.
- Re-registering does not overwrite the stored name or email (no profile editing yet). Unticking marketing on re-registration records a withdrawal if marketing was granted.

### Phone numbers

`normalizePhone` returns E.164 or rejects:
- Romanian numbers must be mobile: `07xx xxx xxx`, `+40 7xx…`, `0040 7xx…`, `407xx…` → `+407xxxxxxxx`. Landlines are rejected (they cannot receive SMS).
- Other countries in international form (`+39…`, `0049…`), 8–15 digits.
- Spaces, dashes, dots and parentheses are ignored; anything else is rejected.

## Authentication architecture

- Customers are Supabase Auth users created by **phone OTP**; employees are email/password users. Both use the same Supabase session cookie, but rights come only from the database:
  - customer = `customers.auth_user_id = auth.uid()` and `status = 'active'` (`private.current_customer_id()`);
  - employee = an active `employees` row and a password session (`private.is_employee()`; the password-session check was added in migration 1400, customer checks are unchanged).
- `register_customer` refuses any Auth user that has an `employees` row, so one account is never both.
- Customer pages use `requireCustomer()` (`src/lib/customer.ts`): no session → `/card/intrare`; session without an active customer → `/inscriere`. `src/proxy.ts` also redirects `/card`, `/card/profil`, `/inscriere/gata` to `/card/intrare` without a session (optimistic only).
- A customer opening `/staff` or `/admin` has no employee row → redirected to `/login`.
- The secret key is not used anywhere in the app (no secret-key client exists since Phase 8B.2).

## Database changes (migrations 400, 500 and 600)

| Object | Purpose |
| --- | --- |
| `customers.auth_user_id` (unique, FK `auth.users`, `on delete set null`) | Link to the verified Auth account. Deleting the Auth user unlinks the profile and keeps the ledger. |
| `private.current_customer_id()` | RLS helper: the caller's active customer id |
| `register_customer(p_full_name, p_email, p_accept_terms, p_terms_version, p_privacy_version, p_marketing, p_marketing_version) → {customer_id, card_id, created, email_saved}` | Registration. Errors: `not_authorized`, `not_allowed` (employee account), `phone_not_verified`, `terms_required`, `consent_version_mismatch`, `phone_conflict`, `customer_not_active`, `card_not_active` |
| `set_marketing_consent(p_granted, p_text_version) → {marketing}` | Grant / withdraw marketing, active customers only. Errors: `not_a_customer`, `invalid_input`, `consent_version_mismatch` |
| `withdraw_my_marketing_consent() → {marketing: false, changed}` | Withdraw only, for the session's active or blocked customer (1500). No arguments: identity from `auth.uid()`. Idempotent (`changed: false` when nothing was granted); records `customer_self_service` and a `consent.marketing` audit row with the customer's status. Errors: `not_a_customer` (no profile, staff, owner, anonymized) |
| `my_marketing_consent() → boolean` | The session's own current marketing choice (1500): `true`/`false` for an active or blocked customer, `null` for anyone else. Nothing else (no history) |
| `get_my_card() → {card: {id, qr_token, created_at} \| null, balance, transactions: [{id, type, delta, created_at}]}` | The caller's active card, balance and last 10 movements; the only way customers read card and ledger data (600) |
| `rotate_card_qr_token(p_card_id) → {card_id}` | New QR token for an active card; the card's customer or the owner (600). Errors: `not_authorized` (also for unknown ids), `card_not_active` |
| `private.consent_text_versions`, `private.require_consent_version()` | Current version per consent text (600); not readable through the API |
| `private.hook_before_user_created(event)` | Restricts Auth account creation to phone sign-ups (500, narrowed in 600) |

Phase 2 and 3 migrations are unchanged; migration 600 narrows what Phase 4 opened.

### Customer read access (all `SELECT`, `to authenticated`)

| Table | Customer sees |
| --- | --- |
| `customers` | own row |
| `consents` | own consent history |
| `loyalty_programs` | programs with status `active` or `paused` (never `draft`) |
| `rewards` | active rewards of a non-draft program |
| `loyalty_cards`, `stamp_transactions`, `reward_redemptions` | **nothing** through the tables: these rows carry employee ids, receipt amounts, visit references and idempotency keys. Use `get_my_card()`. |

They are added to the employee policies (Postgres OR-s permissive policies), so employee access is unchanged. Customers still have **no** `INSERT/UPDATE/DELETE` on any table; their only writes are `register_customer`, `set_marketing_consent`, `withdraw_my_marketing_consent` (also when blocked) and `rotate_card_qr_token`. They cannot see `employees`, `audit_logs`, `offers` or `referrals`.

## Customer and card states

| State | What the customer gets |
| --- | --- |
| `customers.status = 'active'`, active card | `/card` and `/card/profil` |
| `customers.status = 'active'`, `loyalty_cards.status = 'blocked'` (the card only) | Signs in normally; `/card` shows no card; `/card/profil` works, including granting and withdrawing marketing. No stamps or rewards on that card; registering again answers `card_not_active`. No app function blocks a card today |
| `customers.status = 'blocked'` (the customer, set by the owner) | Every card page sends them to `/card/suspendat`. The database gives them nothing of their own (`private.current_customer_id()` is null, so RLS and `get_my_card` show nothing) except `my_customer_status`, `my_marketing_consent` and `withdraw_my_marketing_consent`. They cannot grant marketing, change the QR code or register again (`customer_not_active`) |
| `customers.status = 'anonymized'` | Treated as no customer profile: sent to registration, which refuses (`customer_not_active`); no consent function answers for them. Nothing sets this state yet (GDPR.md) |

**Suspended-card page** (`/card/suspendat`, `src/lib/customer.ts` → `requireSuspendedCustomer`, `src/components/customer-suspended.tsx`):
- It does not use `getCurrentCustomer()` / `requireCustomer()`: those find active customers only and grant the card. The guard checks the session, then `my_customer_status()`: `blocked` stays, `active` goes to `/card`, anything else (no profile, staff, owner, anonymized) to `/inscriere?neinscris=1` before any consent is read. The proxy sends visitors without a session to `/card/intrare`.
- The page reads only `my_marketing_consent()`. `true`: the withdrawal button. `false`: „Nu primești oferte și noutăți…”, no button. `null` or an error: a neutral „Nu putem afișa acum…”, never shown as granted or withdrawn. There is no button to grant on this page.
- The button calls the Server Action `withdrawMyMarketingConsent`: session required, nothing read from the form, `withdraw_my_marketing_consent()` without arguments, then back to `/card/suspendat` (fresh render, no new sign-in). Any refusal or failure is shown only as „Nu am putut salva alegerea”; a non-customer who posts to it is then sent away by the guard.
- A customer unblocked while the page is open can still withdraw from it; the next load sends them to `/card`.

## The card page

- All numbers come from the database with the customer's own session: card and balance from `get_my_card()`, threshold and expiry from the live program, rewards from `rewards`. Nothing is hardcoded (`src/lib/card-view.ts`).
- No live program (draft): "Programul de fidelitate se pregătește…", no progress, no rewards.
- Paused: balance shown, rewards never marked available, and „Programul Amici di Cannoleria e în pauză. Ștampilele tale rămân pe card și nu expiră cât durează pauza.” (the pause does not count towards the expiry, migration 1300). An expiry period of N days means N × 24 hours of live time from the last visit, not calendar days.
- History („Vizitele tale”): the last 10 ledger rows in the order they were written; a correction that changed no balance reads „Corecție fără efect asupra soldului”, amount 0.
- Active: progress `balance / stamp_threshold`, rewards marked available only when the balance covers them and they are inside their validity window. Redemption still happens only at the counter, by an employee.

**Layout (2026-11-28, premium pass).** The card page is a Wallet-style stack: the graphite stamp card in front (count, stamp grid in balanced rows, the next reward from the database), the QR card and the rewards card tucked below as strips. Tapping a strip raises that card with a view transition (instant under reduced motion) and moves focus to it. When a reward is ready, the card's bottom line turns orange. The QR card shows the holder's name, the card number and "Valabil doar la Cannoleria Titulescu".

**Exclusivity.** Every customer page ends with "Doar la Cannoleria Titulescu. Cardul Amici di Cannoleria și ofertele lui nu sunt valabile în alte locații Cannoleria." The sign-up page and the QR card also carry a short "Valabil doar la Cannoleria Titulescu" label.

**Copy** is written for the strategy's ideal customer (Sector 1, 25+, wants a calm place with an Italian atmosphere) in a host's voice; it names no rule, reward or price that the owner has not configured. Display face: Bricolage Grotesque (provisional, with the palette). Visual rules: DESIGN.md.

## QR token

**New code (Phase 8A).** On the card, "Codul a ajuns la altcineva?" → "Schimbă codul" (confirmed) calls `rotateMyQrCode`, which takes the card from the customer's own session and calls `rotate_card_qr_token`; the old code stops working at once, the balance stays, one change per minute. A **blocked** customer is sent to `/card/suspendat` (a plain message, no reason given) instead of the registration form, using `my_customer_status()` (own status only).


- `loyalty_cards.qr_token`: 64 hex characters, generated in the database from two `gen_random_uuid()` values (2 × 122 random bits from PostgreSQL's cryptographic random source, 244 bits in total), unique.
- The QR code encodes only this token: no phone, email, name or database id. It is rendered on the server as an SVG data URL (`qrcode` package).
- **No API role can list tokens** (600): `qr_token` is excluded from the column privileges of `authenticated`, so neither staff nor the owner can read or filter on it through the Data API. Staff get the token only by scanning the customer's QR; `award_stamp` and `redeem_reward` (SECURITY DEFINER) still match it. A customer gets their own token only from `get_my_card()`.
- Guessing: 2^244 possibilities; `award_stamp` with an unknown token only says `card_not_found`, and only employees can call it. Card ids are random UUIDs and are not accepted where a token is expected.
- The token is a bearer identifier: anyone holding a photo of the QR can show it at the counter. Stamps only benefit the card owner; redemptions need an employee, who should check the customer (Phase 5).
- "Card nr." on the card is the first 8 characters of the card id, shown for support; it is not in the QR.
- "Codul nu se scanează?" (Phase 5) shows the token in groups of four and a "Copiază codul" button, so staff can type or paste it when the camera fails ([STAFF.md](STAFF.md)). Shown only to the signed-in card owner.

### Rotation

`rotate_card_qr_token(card_id)` writes a new random token **on the same card row** (customer: own active card; owner: any active card; staff: no). Effects:
- The old QR stops working at once (`card_not_found` when scanned); the new one works immediately.
- Card id, ledger, balance, redemptions and consents are untouched, because they reference the card id, not the token. Nothing is copied or migrated.
- A printed or screenshotted old QR is dead; the customer must reopen `/card` to get the new one.
- An `award_stamp` / `redeem_reward` retry with the same idempotency key but the old token is not treated as a replay (the replay check compares the token), so a staff device must rescan after a rotation.
- Audited as `card.qr_rotated` (no token values in the log).
- Not wired into a screen yet: a "new QR code" button on `/card/profil` and an owner action are Phase 5/6 UI work. Who may rotate (e.g. staff at the counter) is _[DE DECIS]_ by the owner.

## Required Supabase configuration

Step-by-step order for a development project: [SUPABASE-SETUP.md](SUPABASE-SETUP.md).

1. **Phone provider**: Authentication → Sign In / Providers → Phone → enable, choose the SMS provider and enter its credentials **in the Supabase dashboard** (never in this app or in `NEXT_PUBLIC_*` variables):
   - Supported: Twilio, Twilio Verify, MessageBird, Vonage, Textlocal. Use one with sending rights to Romanian mobiles (check sender ID rules for Romania).
   - Keep the OTP expiry short (e.g. 300 s) and the default 6-digit code.
2. **Phone confirmation must stay ON (SMS autoconfirm OFF).** With SMS autoconfirm, Supabase marks a phone confirmed at `/signup` without any code (verified in `supabase/auth` `internal/api/signup.go`), and `register_customer` trusts `phone_confirmed_at`: anyone could then claim a phone number and an existing card linked to it. _Needs checking on the real project: the exact dashboard switch name._
3. **Allow new users to sign up: ON.** Phone OTP creates the Auth user on first sign-in; with sign-ups off, new customers cannot join.
4. **Before User Created hook: ON** (Authentication → Hooks → Before User Created → Postgres → `private.hook_before_user_created`). After migration 600 it allows **phone sign-ups only**; every email, invite, magic link, OAuth, SSO, Web3 and anonymous sign-up gets 403. Staff accounts are created with **Add user → Create new user** (Admin API), which does not call the hook (see below). Do not use "Invite user": it calls the hook and is rejected.
5. **Anonymous sign-ins: OFF** (default). The hook rejects them anyway.
6. **Rate limits and CAPTCHA**: see "SMS abuse protection" below.
7. **Test phone numbers** for development and the integration tests (Authentication → Providers → Phone → Test phone numbers, e.g. `40700000001=123456`): no SMS is sent.

## Security review (Phase 4.1)

Reviewed with the Cloudflare `security-audit` skill (guidance mode: auth, data isolation, resource exhaustion) and the Claude-BugHunter checklists (`hunt-nextjs`, `hunt-brute-force`, `hunt-idor`, `hunt-race-condition`). The Supabase Auth behavior below was read in the `supabase/auth` source (commit `0725a1d`, 25 Nov 2026), not assumed.

### Which account-creation flows call the sign-up hook

| Flow | Calls the hook (GoTrue source) | Our hook | Locally simulated | Needs a real project |
| --- | --- | --- | --- | --- |
| Phone OTP, first sign-in (`/otp` → signup) | yes (`signup.go`) | **allow** | yes (`signup-hook.test.ts`) | SMS delivery, provider |
| Phone + password `/signup` | yes | allow; the phone still needs the OTP (item 2 above) | yes | autoconfirm setting |
| Email + password `/signup` | yes | reject | yes | `customer-otp.test.ts` |
| Email magic link / email OTP that creates a user | yes (via signup) | reject | yes | — |
| Invite (`/invite`, Dashboard "Invite user"), `generate_link` signup/invite | yes (`invite.go`, `mail.go`) | reject | yes | — |
| OAuth, OIDC `id_token` | yes, only when a new account would be created (`external.go`, `token_oidc.go`) | reject | yes | — |
| SAML SSO | yes (`samlacs.go`) | reject | yes | — |
| Web3 | yes (`web3.go`) | reject | yes | — |
| Anonymous sign-in | yes (`anonymous.go`; no provider, `is_anonymous = true`) | reject | yes | `customer-otp.test.ts` |
| **Admin API** `POST /admin/users` (`auth.admin.createUser`), used for employee provisioning | **no** (`admin.go` has no hook call) | not applied | no (Auth server not simulated) | `customer-otp.test.ts` (needs `SUPABASE_SECRET_KEY`); that Dashboard "Add user → Create new user" uses this API is Supabase product behavior, not visible in the GoTrue source |
| SQL insert into `auth.users` | no (bypasses Auth) | not applied | — | owner-only access |

Consequences:
- The Phase 4 email allowlist was not needed for the documented staff process (Admin API) and only let anyone self-sign-up with an allowlisted address before the owner created it. Migration 600 removes it.
- Dashboard buttons: "Invite user" calls `/invite` (hook runs, rejected). "Create new user" is assumed to call the Admin API (hook skipped); the Supabase docs do not say so, hence the integration test.
- The hook is a cleanliness control (no stray accounts), **not** the employee protection: see the guards below and [AUTH.md](AUTH.md#creating-employee-accounts).
- **No path gives privileges.** Being an Auth user grants nothing: employee rights need an `employees` row (only the owner can insert one, with SQL), customer data needs a verified phone and a `customers` row. `register_customer` refuses accounts that have an `employees` row. Tested in `authorization.test.ts`, `customers.test.ts`.
- Owner rule: link an `employees` row only to an Auth user you created yourself in Add user. If Add user says the email already exists, do not link that existing user: check who created it first.

### SMS abuse protection

The publishable key is public, so anyone can call Supabase Auth `/otp` and `/verify` directly, without this app. **Limits implemented only in the Next.js app would therefore protect nothing**; the effective controls are on the Supabase side:

| Control | Where | Status |
| --- | --- | --- |
| Rate limits on `/otp` and `/verify`, keyed by client IP (verified in `internal/api/middleware.go`), and on SMS sent | Supabase Auth (`GOTRUE_RATE_LIMIT_OTP`, `GOTRUE_RATE_LIMIT_VERIFY`, `GOTRUE_RATE_LIMIT_SMS_SENT`; code defaults 30; hosted values in Authentication → Rate Limits) | configure; values _[DE DECIS]_ from expected sign-ups per hour |
| Minimum interval between two SMS to the same number | Supabase (`GOTRUE_SMS_MAX_FREQUENCY`) | configure (e.g. 60 s) |
| Short OTP expiry, 6 digits | Supabase phone provider | configure (e.g. 300 s) |
| Wrong-code attempts | Bounded by OTP expiry + verify rate limit | Supabase does not document a per-code attempt lock; _not verified_ |
| CAPTCHA | Supabase Bot and Abuse Protection (hCaptcha / Cloudflare Turnstile), secret stored in Supabase. In the Auth source it is checked on `/otp`, `/signup`, `/recover`, `/resend`, `/magiclink` and `/token` for **password sign-in**, not on `/verify`; requests with admin credentials skip it | **integration point ready** in the browser (`phone-flow.tsx` reads `cf-turnstile-response` / `h-captcha-response` and `sendCode` passes it as `captchaToken`). Still needed: the widget in the phone form **and** in the staff login form, plus the token in `signInWithPassword`. Do not switch it on before that: it would block customer codes and staff login. Checklist: [SUPABASE-SETUP.md](SUPABASE-SETUP.md#8-captcha-only-after-the-widgets-exist). |
| Destination countries | SMS provider geo permissions (e.g. Twilio Verify Fraud Guard / geo permissions) | **strongly recommended**: the app accepts any country in international form, and SMS pumping targets expensive destinations. Allowed countries _[DE DECIS]_. |
| Spending cap and alerts | SMS provider account | configure |
| Monitoring | Supabase Auth logs (Logs → Auth: `/otp` volume, 429s, failed verifies), SMS provider delivery and spend dashboards | review weekly at first; alert thresholds _[DE DECIS]_ |

**Client IP (resolved in Phase 7).** Codes used to be sent from the server, so Supabase saw one IP for all customers. Since Phase 7 the browser sends and verifies them, so the per-IP limits apply per visitor; no `X-Forwarded-For` or `Sb-Forwarded-For` header is used or trusted. Details: [SUPABASE-SETUP.md](SUPABASE-SETUP.md#6-sms-and-otp).

### Logging

- The app writes no logs of its own (`console.*` is not used in `src/`). Phone numbers, codes and QR tokens are never logged by the app; `audit_logs` stores ids and flags only (no phone, no token, tested for rotation).
- Supabase Auth logs and the SMS provider logs do contain phone numbers and request IPs: they are processors' logs, covered in [GDPR.md](GDPR.md).

## Environment variables

No new variables for the app. The real integration tests need the variables listed in [SUPABASE-SETUP.md](SUPABASE-SETUP.md#2-environment-variables) (two test phone numbers among them).

## Tests

| File | Kind | What |
| --- | --- | --- |
| `tests/unit/registration.test.ts` | Pure unit | phone normalization, form validation and Romanian messages, card progress / draft / paused display |
| `tests/unit/customer.mocked.test.ts` | **Mocked** Supabase | browser OTP steps (no enumeration, CAPTCHA token pass-through, rate-limit and provider messages, code format), server finish (session required, Zod again, consent versions, ignored browser fields, email-not-saved notice), guards, proxy; suspended-card page (guard per status, withdrawal action without arguments, ignored form fields, `null` choice, rendered states, no card data) |
| `tests/db/marketing-withdrawal.test.ts` | **Database** | `withdraw_my_marketing_consent` and `my_marketing_consent` for active, blocked, anonymized, anon, staff, owner; idempotency; shape and grants; consent order under concurrency (withdrawal vs grant, block, unblock, re-registration) |
| `tests/e2e/public.spec.ts` | **Browser**, no Supabase | among the public checks: `/card/suspendat` shows no consent choice or button without a session |
| `tests/db/customers.test.ts` | **Database** (PostgreSQL 17 + stub) | verified-phone registration, duplicates, concurrency, consent separation, isolation between customers, forbidden writes and ledger calls, QR token format and guessing |
| `tests/db/signup-hook.test.ts` | **Database** | Before User Created hook decisions for every provider shape, privileges |
| `tests/db/migrations.test.ts` | **Database** | Migration order, no PUBLIC/anon execute, search_path and owner on every function, exact policy list, table and column grants, employee provisioning guard |
| `tests/db/hardening.test.ts` | **Database** | Phase 4.1/4.2 regressions (rotation under concurrency and with history included): `get_my_card` without internal fields, no token listing, rotation, server-decided consent versions, immutable consent, no email probing |
| `tests/integration/customer-otp.test.ts` | **Real integration** | phone OTP, registration, `get_my_card`, token column closed, hook (email + anonymous rejected, Admin API allowed), consent versions, two customers isolated, on a real Supabase project; listed as skipped in `npm test`, fails in `npm run test:integration` until configured |

## Known limitations

- Real phone OTP, the SMS provider, the hook, CAPTCHA and the rate limits have not been tested on a real Supabase project.
- CAPTCHA: the token is passed from the browser to Supabase; the widget and the provider choice are pending.
- No profile editing, data export or account deletion yet: requests are handled manually (checklist in [GDPR.md](GDPR.md)).
- Legal texts are placeholders; consent versions are `draft-2026-11`.
- Brand: colors are provisional, from the public website; official palette, fonts, SVG logo and favicon are still missing.
