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
| Recent activity | The location's last 30 stamps, redemptions and corrections, by day, with the employee's name; "Fără QR" and "Anulată" marks | `staff_recent_operations` |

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
- Balances are never computed in the app: they come back from the database after each operation.
- Duplicate taps and retries reuse the same idempotency key; concurrent requests are serialized by the card lock in `award_stamp` / `redeem_reward` (tests: `award-stamp.test.ts`, `redeem-reverse.test.ts`, `staff.test.ts`).
- **Stamp without QR (owner decision, Phase 5).** After a phone lookup staff may award a stamp. It goes through `award_stamp` unchanged (same rules, lock, idempotency) and is audited as `stamp.award_without_qr`; the activity list marks it "Fără QR" so the owner can review it. This re-opens what migration 600 closed for stamps: anyone who knows a customer's number can be stamped without being present. Rewards still require the QR.
- Phone lookup: exact number only (no partial search), at most 30 lookups per employee per 10 minutes (a security bound, tunable in migration 800), each lookup audited without the number.
- Staff cannot change customer details or marketing consent: no such function exists for them.

## Customer side

The customer card (`/card`) now has "Codul nu se scanează?": the code in groups of four for reading aloud or typing, and "Copiază codul" (the clipboard needs HTTPS). It warns the customer not to share the code.

## Tests

| File | Kind | What |
| --- | --- | --- |
| `tests/db/staff.test.ts` | **Database** (PostgreSQL 17) | preview contents and minimisation, draft/paused program, unknown/rotated/blocked/replaced cards, blocked customers, phone lookup (audit, rate limit, window), stamp by phone (rules, duplicates, concurrency, audit), activity (all employees, flags, no ids), refusals for customers, disabled employees and anonymous visitors |
| `tests/unit/staff.mocked.test.ts` | **Mocked** Supabase | access to every action, `/login` on expired session, input validation before the database, code normalisation, messages with the owner's numbers, unknown failures, redemption, helpers, activity list states |
| `tests/db/authorization.test.ts`, `migrations.test.ts` | Database | the new functions in the allow-list; privileges, `search_path`, owner |

Not testable locally: the live camera on real phones (jsQR decoding is a library), real Supabase calls (`tests/integration` stays skipped until a project is configured).

## Known limitations

- Not run against a real Supabase project or on a physical phone yet.
- The camera needs HTTPS (production on Vercel is HTTPS; `next dev` over a LAN IP is not).
- No offline queue: without a connection nothing is recorded, and staff are told so.
- Activity shows the last 30 operations; filters and full history belong to the owner dashboard (Phase 6).
- Who may rotate a customer's code at the counter is still an owner decision (only customer and owner can, today).
