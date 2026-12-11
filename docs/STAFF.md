# Staff dashboard (`/staff`)

The counter screen for Cannoleria staff and the owner, built for their own Android phone or iPhone during service. One column, large touch targets (≥ 44 px), Romanian, provisional brand tokens only (ink, white, orange; no invented colors or logo). Design notes: [PRODUCT.md](../PRODUCT.md) and `.impeccable/surfaces/src-app-staff-page-tsx.md`.

## What staff can do

| Step | How | Database |
| --- | --- | --- |
| Identify by QR | "Scanează cardul" opens the camera (permission asked at that tap), reads the QR with jsQR, stops the camera | `staff_card_preview(token)` |
| Identify by code | "Cod manual": type or paste the 64-character code; spaces, dashes and capitals are ignored | `staff_card_preview(token)` |
| Identify by phone | "După telefon": exact mobile number | `staff_find_customer(phone)`, rate limited, audited |
| See the card | First name + initial, last 3 phone digits, card number, balance as the stamp card (circles up to the owner's threshold), rewards | — |
| Award a stamp | "Acordă ștampila" (receipt field only when the owner set a minimum) | `award_stamp` (QR) or `award_stamp_by_phone` (lookup) |
| Hand out a reward | "Folosește" → confirm panel → "Confirmă"; only after a scan or typed code | `redeem_reward` |
| Recent activity | The location's last 30 stamps, redemptions and corrections, by day, in the order they were written, with the employee's name; "Fără QR" and "Anulată" marks; an owner's annulment that changed no balance reads "Corecție fără efect asupra soldului" | `staff_recent_operations` |

Scanning or typing a code **never** awards anything: it only shows the card. Every stamp or reward is a separate tap.

The owner also gets a "Panou proprietar" tab in the navigation. Logout is the icon in the header.

## States

- **Program draft or missing**: the start screen and the card say why ("Programul de fidelitate este în pregătire…"); the stamp button is disabled; no rewards are listed. **Paused**: same, with its own text.
- **Unknown or rotated code**: "Card necunoscut… poate clientul a primit un cod nou" (the two cases look the same on purpose). **Blocked or replaced card / blocked customer**: tells staff to send the customer to the owner.
- **Rule refusals** use the owner's numbers: minimum receipt (`receipt_below_minimum`), minimum minutes between stamps (`stamp_too_soon`), not enough stamps, reward no longer available.
- **No answer from the server** (dropped connection, server error): "Nu am primit răspuns… nu se va înregistra de două ori". The idempotency key is kept until a success, so pressing again is safe. A repeated request answers "era deja înregistrată".
- **Session expired / employee disabled**: any action sends the employee to `/login`.
- **Camera**: refused, missing, busy or not on HTTPS → a Romanian message and the manual code stays available.
- **Activity**: empty and error states.

## Security decisions

- Every Server Action (`src/lib/staff-actions.ts`) checks the employee again, validates input with Zod (token format, E.164 phone, UUID keys, receipt amount) and calls a database function with the employee's own session. The database checks the employee, card, customer and program again; nothing is trusted because the browser sent it.
- Staff still cannot read QR tokens or customer ids through the API (migration 600). The new functions return no ids, tokens, phone numbers or emails; reward ids are returned because `redeem_reward` needs them.
- Since migration 1200 staff cannot read the customer tables at all (`customers`, `loyalty_cards`, `stamp_transactions`, `reward_redemptions`, `referrals`), only their own `employees` row. Before, an employee's session plus the public API key could list every customer's name, phone and email directly, around the masking, the limit and the audit below.
- Balances are never computed in the app: they come back from the database after each operation.
- Duplicate taps and retries reuse the same idempotency key; concurrent requests are serialized by the card lock in `award_stamp` / `redeem_reward` (tests: `award-stamp.test.ts`, `redeem-reverse.test.ts`, `staff.test.ts`).
- **Stamp without QR (owner decision, Phase 5).** After a phone lookup staff may award a stamp. It goes through the same code as `award_stamp` (same rules, locks, idempotency), is recorded on its ledger row with source `phone` (migration 1300; no phone number there) and is audited as `stamp.award_without_qr`; the activity list marks it "Fără QR" (from the ledger row) so the owner can review it. If the owner pauses the program while a stamp or reward is being given, the operation that started first finishes; one that arrives after the pause is refused with the paused-program message. This re-opens what migration 600 closed for stamps: anyone who knows a customer's number can be stamped without being present. Rewards still require the QR.
- Phone lookup: exact number only (no partial search), at most 30 lookups per employee per 10 minutes (a security bound, tunable in migration 800), each lookup audited without the number.
- Shared limit (migration 1200): every identification by phone ("După telefon") and every stamp by phone counts as one lookup against the same 30 per employee per 10 minutes, refused attempts and retries included, each with a `customer.lookup` audit row (`via: award_by_phone` for stamps). That includes a lookup that finds a replaced or blocked card or a blocked customer: staff get only the code (`card_not_active`, `customer_not_active`), nothing else about the customer. A phone stamp is two lookups (find, then stamp), so the current limit allows about 15 phone stamps per employee per 10 minutes. An employee's simultaneous calls wait for each other (an advisory lock per employee), so they cannot pass the limit together; other employees never wait.
- Over the limit (migration 1200): both functions answer `{"error": "lookup_rate_limited"}` without looking the number up, and record a `customer.lookup_rate_limited` row (no customer, no number) that does not count toward the limit, at most one per employee per minute, so repeated refused calls cannot fill the audit log. The owner sees that the limit was hit, not how many times.
- Stamp by phone answers (migration 1200): E.164 check first; after the lookup, a refusal comes back as `{"error": code}` (an exception would roll back the audit row) and any unexpected database error as `stamp_failed` ("Ștampila nu a fost înregistrată. Încearcă din nou."), never PostgreSQL's own message. Then nothing but the lookup row is written: the stamp and its audit row are undone together. `awardStamp` shows these like any other refusal.
- Deploy order for migration 1200: the app first, then the migration. The current app reads both the old answer (an exception) and the new `{"error": code}` of both phone functions; an older app would show a refused phone stamp as awarded and try to open a card from a refused lookup.
- Staff cannot change customer details or marketing consent: no such function exists for them.

## Customer side

The customer card (`/card`) now has "Codul nu se scanează?": the code in groups of four for reading aloud or typing, and "Copiază codul" (the clipboard needs HTTPS). It warns the customer not to share the code.

## Tests

| File | Kind | What |
| --- | --- | --- |
| `tests/db/staff.test.ts` | **Database** (PostgreSQL 17) | preview contents and minimisation, draft/paused program, unknown/rotated/blocked/replaced cards, blocked customers, phone lookup (audit, rate limit, window), stamp by phone (rules as `{error}`, every attempt audited as a lookup, malformed number, shared limit, window, duplicates, concurrency, audit), simultaneous lookups from 29 used (the others wait, then are refused; a burst of 8 lets one through; other employees do not wait), failures inside `award_stamp` (numeric overflow, constraint, reused key) keep the lookup row and write no partial stamp, lookups of a replaced or blocked card or a blocked customer kept and counted with only the code returned, refused calls recorded once a minute and never counted, activity (all employees, flags, no ids), refusals for customers, disabled employees and anonymous visitors |
| `tests/db/staff-data-access.test.ts` | **Database** | migration 1200: staff read no customer, card, ledger, redemption or referral row and only their own employee row; program, rewards and every counter function still work with the right balance; the owner keeps direct reads (never the QR token) and loses them when disabled; customers keep their own profile, consents and card |
| `tests/unit/staff.mocked.test.ts` | **Mocked** Supabase | access to every action, `/login` on expired session, input validation before the database, code normalisation, messages with the owner's numbers, unknown failures, redemption, helpers, activity list states |
| `tests/db/authorization.test.ts`, `migrations.test.ts` | Database | the new functions in the allow-list; privileges, `search_path`, owner |

Not testable locally: the live camera on real phones (jsQR decoding is a library), real Supabase calls (`tests/integration` stays skipped until a project is configured).

## Known limitations

- Not run against a real Supabase project or on a physical phone yet.
- The camera needs HTTPS (production on Vercel is HTTPS; `next dev` over a LAN IP is not).
- No offline queue: without a connection nothing is recorded, and staff are told so.
- Activity shows the last 30 operations; filters and full history belong to the owner dashboard (Phase 6).
- Who may rotate a customer's code at the counter is still an owner decision (only customer and owner can, today).
