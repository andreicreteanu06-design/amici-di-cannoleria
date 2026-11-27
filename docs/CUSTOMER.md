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
| `/termeni`, `/confidentialitate` | Legal texts: **placeholders** until the owner / legal advisor approves them | public |

## Flow

```
/inscriere ──form──► phoneStep(send) ── Zod + normalizePhone ──► signInWithOtp(phone, shouldCreateUser)
                                                                       │ SMS (provider configured in Supabase)
           ◄── "Dacă numărul este corect, vei primi..." (same text for every number)
code step ──► phoneStep(verify) ── verifyOtp(phone, code, 'sms') ──► Supabase session cookie
                                  └─► rpc register_customer(name, email, terms=true, versions from server, marketing)
                                       ├─ phone taken from auth.users (phone_confirmed_at must be set)
                                       ├─ creates or links the customer, creates the active card
                                       └─ records consents ──► redirect /inscriere/gata
/card/intrare ──► same two steps without the profile fields ──► /card, or /inscriere if there is no card yet
```

- The form is validated on every step (`src/lib/registration.ts`); only the listed fields are read. Consent text versions come from `CONSENT_VERSIONS` on the server, never from the browser.
- **No account enumeration before verification.** Sending a code gives the same answer for every number (sign-in also uses `shouldCreateUser: true`). Only after a correct code does the user learn whether a card exists, and by then they have proved they own the number.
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
  - employee = an active `employees` row (`private.is_employee()`, unchanged).
- `register_customer` refuses any Auth user that has an `employees` row, so one account is never both.
- Customer pages use `requireCustomer()` (`src/lib/customer.ts`): no session → `/card/intrare`; session without an active customer → `/inscriere`. `src/proxy.ts` also redirects `/card`, `/card/profil`, `/inscriere/gata` to `/card/intrare` without a session (optimistic only).
- A customer opening `/staff` or `/admin` has no employee row → redirected to `/login`.
- `src/lib/supabase/admin.ts` (secret key) is not used anywhere in the customer flow.

## Database changes (migrations 400 and 500)

| Object | Purpose |
| --- | --- |
| `customers.auth_user_id` (unique, FK `auth.users`, `on delete set null`) | Link to the verified Auth account. Deleting the Auth user unlinks the profile and keeps the ledger. |
| `private.current_customer_id()` | RLS helper: the caller's active customer id |
| `register_customer(p_full_name, p_email, p_accept_terms, p_terms_version, p_privacy_version, p_marketing, p_marketing_version) → {customer_id, card_id, created}` | Registration. Errors: `not_authorized`, `not_allowed` (employee account), `phone_not_verified`, `terms_required`, `consent_version_required`, `phone_conflict`, `email_in_use`, `customer_not_active`, `card_not_active` |
| `set_marketing_consent(p_granted, p_text_version) → {marketing}` | Grant / withdraw marketing. Errors: `not_a_customer`, `invalid_input` |
| `private.staff_signup_allowlist`, `private.hook_before_user_created(event)` | Restricts Auth account creation (see below) |

Phase 2 and 3 tables, functions and policies are unchanged.

### RLS policies added (all `SELECT`, `to authenticated`)

| Table | Customer sees |
| --- | --- |
| `customers` | own row |
| `loyalty_cards` | own cards |
| `stamp_transactions`, `reward_redemptions` | rows of own cards |
| `consents` | own consent history |
| `loyalty_programs` | programs with status `active` or `paused` (never `draft`) |
| `rewards` | active rewards of a non-draft program |

They are added to the employee policies (Postgres OR-s permissive policies), so employee access is unchanged. Customers still have **no** `INSERT/UPDATE/DELETE` on any table; their only writes are the two functions above. They cannot see `employees`, `audit_logs`, `offers` or `referrals`.

## The card page

- All numbers come from the database with the customer's own session: balance from `calculate_stamp_balance`, threshold and expiry from the live program, rewards from `rewards`. Nothing is hardcoded (`src/lib/card-view.ts`).
- No live program (draft): "Programul de fidelitate se pregătește…", no progress, no rewards.
- Paused: balance shown, rewards never marked available.
- Active: progress `balance / stamp_threshold`, rewards marked available only when the balance covers them and they are inside their validity window. Redemption still happens only at the counter, by an employee.

## QR token

- `loyalty_cards.qr_token`: 64 hex characters, generated in the database from two `gen_random_uuid()` values (2 × 122 random bits from PostgreSQL's cryptographic random source, 244 bits in total), unique.
- The QR code encodes only this token: no phone, email, name or database id. It is rendered on the server as an SVG data URL (`qrcode` package).
- A customer can read only their own token (RLS). Employees can read all tokens (needed to scan in Phase 5).
- Guessing: 2^244 possibilities; `award_stamp` with an unknown token only says `card_not_found`, and only employees can call it.
- The token is a bearer identifier: anyone holding a photo of the QR can show it at the counter. Stamps only benefit the card owner; redemptions need an employee, who should check the customer (Phase 5). There is no token rotation yet.
- "Card nr." on the card is the first 8 characters of the card id, shown for support; it is not in the QR.

## Required Supabase configuration

1. **Phone provider**: Authentication → Sign In / Providers → Phone → enable, choose the SMS provider and enter its credentials:
   - Supported: Twilio, Twilio Verify, MessageBird, Vonage, Textlocal. Use one with sending rights to Romanian mobiles (Twilio is the common choice; check sender ID rules for Romania).
   - Keep the OTP expiry short (e.g. 300 s) and the default 6-digit code.
2. **Allow new users to sign up: ON.** Phone OTP creates the Auth user on first sign-in; with sign-ups off, new customers cannot join.
3. **Before User Created hook: ON** (Authentication → Hooks → Before User Created → Postgres → `private.hook_before_user_created`). It allows only phone sign-ups and emails on `private.staff_signup_allowlist`; all other email, OAuth and anonymous sign-ups get 403. This replaces the Phase 3 advice to switch sign-ups off.
4. **Anonymous sign-ins: OFF** (default).
5. **Rate limits** (Authentication → Rate Limits): limit SMS per hour to what the shop needs. **Strongly recommended: CAPTCHA** (Authentication → Attack Protection, hCaptcha or Cloudflare Turnstile) against SMS-pumping abuse; this needs a small change in the form to pass the CAPTCHA token (not implemented).
6. **Test phone numbers** for development and the integration tests (Authentication → Providers → Phone → Test phone numbers, e.g. `40700000001=123456`): no SMS is sent.

Not verified yet on a real project: that the hook runs for every sign-up path (the Supabase docs do not list them) and that phone OTP works with the chosen provider. `tests/integration/customer-otp.test.ts` checks both once configured.

## Environment variables

No new variables for the app. For the real integration tests only (`.env.local`):

| Variable | Meaning |
| --- | --- |
| `SUPABASE_INTEGRATION=1` | Opt in to tests against the development project |
| `SUPABASE_TEST_PHONE`, `SUPABASE_TEST_OTP` | A Supabase test phone number (E.164) and its fixed code |
| `SUPABASE_TEST_PHONE_2`, `SUPABASE_TEST_OTP_2` | Optional second test number for the isolation test |

## Tests

| File | Kind | What |
| --- | --- | --- |
| `tests/unit/registration.test.ts` | Pure unit | phone normalization, form validation and Romanian messages, card progress / draft / paused display |
| `tests/unit/customer.mocked.test.ts` | **Mocked** Supabase | OTP send/verify decisions, no enumeration, server-side consent versions, ignored browser fields, guards, proxy |
| `tests/db/customers.test.ts` | **Database** (PostgreSQL 17 + stub) | verified-phone registration, duplicates, concurrency, consent separation, isolation between customers, forbidden writes and ledger calls, QR token format and guessing |
| `tests/db/signup-hook.test.ts` | **Database** | Before User Created hook decisions and privileges |
| `tests/integration/customer-otp.test.ts` | **Real integration** | phone OTP, registration, RLS, hook, consent on a real Supabase project; skipped until configured |

## Known limitations

- Real phone OTP, the SMS provider and the hook have not been tested on a real Supabase project.
- No CAPTCHA: SMS cost abuse is limited only by Supabase rate limits.
- No profile editing, data export or account deletion yet: requests go to the contact address on `/card/profil` (placeholder) and are handled manually.
- Legal texts are placeholders; consent versions are `draft-2026-11`.
- A customer calling `register_customer` directly through the API can record any non-empty version string for their own consent; versions are not checked against a list in the database.
- After a correct code, a duplicate email is reported (`email_in_use`), so a phone owner can learn that an email is registered.
- Customers can see the `employee_id` (a UUID) on their own ledger rows.
- The QR token cannot be rotated yet.
- Brand: colors are provisional, from the public website; official palette, fonts, SVG logo and favicon are still missing.
