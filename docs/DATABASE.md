# Database

PostgreSQL (Supabase). Schema in `supabase/migrations/`, applied in filename order:

| Migration | Contents |
| --- | --- |
| `20261127000100_core_schema.sql` | Tables, constraints, indexes, append-only guards, config audit triggers |
| `20261127000200_ledger_functions.sql` | `calculate_stamp_balance`, `award_stamp`, `redeem_reward`, `reverse_stamp_transaction` |
| `20261127000300_rls_and_grants.sql` | Privileges and Row Level Security |
| `20261127000400_customer_access.sql` | `customers.auth_user_id`, customer read policies, `register_customer`, `set_marketing_consent` (see CUSTOMER.md) |
| `20261127000500_signup_hook.sql` | `private.hook_before_user_created` Auth hook (see CUSTOMER.md) |
| `20261127000600_security_hardening.sql` | Phase 4.1: `get_my_card`, `rotate_card_qr_token`, `qr_token` closed to API roles, consent versions in the database, phone-only sign-up hook; drops the customer read policies on cards, ledger and redemptions (`get_my_card` replaces them) and the `staff_signup_allowlist` table from 500 (see CUSTOMER.md) |
| `20261127000700_employee_link_guard.sql` | Phase 4.2: refuses linking an employee to an Auth user without email or to a customer |
| `20261128000800_staff_dashboard.sql` | Phase 5: `staff_card_preview`, `staff_find_customer`, `award_stamp_by_phone`, `staff_recent_operations` (see STAFF.md) |
| `20261128000900_owner_dashboard.sql` | Phase 6: the owner's write path (`admin_save_program`, `admin_set_program_status`, rewards, employees) and reads (customers, overview, analytics), see ADMIN.md |
| `20261208001000_pre_pilot.sql` | Phase 8A: `rotate_card_qr_token` gets a one-minute repeat guard and records who rotated; `admin_set_customer_status` (owner block/unblock, reason required to block, audited), `admin_customer_events`, `my_customer_status` |
| `20261208001100_owner_reversal.sql` | Phase 8B.7: `admin_customer_detail` also returns each ledger row's `id` (owner only, same signature and grants), so the profile screen can call `reverse_stamp_transaction`; nothing else changes |
| `20261209001200_staff_data_minimisation.sql` | Security fix after the independent audit (HIGH-01, HIGH-02): the read policies on `customers`, `loyalty_cards`, `stamp_transactions`, `reward_redemptions` and `referrals` let only the owner through (they let every active employee through before); `employees_read` = own active row or the owner. `award_stamp_by_phone`: E.164 check, the phone-lookup limit shared with `staff_find_customer`, a `customer.lookup` audit row for every attempt; the stamp and its audit row run in a subtransaction, so a refusal comes back as `{"error": code}` and any other error as `{"error": "stamp_failed"}`, with nothing written but the lookup row (an exception would roll that back too). `staff_find_customer` likewise returns a replaced or blocked card or a blocked customer as `{"error": code}` (only the code), so that lookup row is kept and counted. Both phone functions check the limit through `private.phone_lookup_allowed`: a per-employee advisory lock before counting, so an employee's simultaneous calls cannot pass the limit together; over the limit they answer `{"error": "lookup_rate_limited"}` and record a `customer.lookup_rate_limited` row (not counted, at most one per employee per minute). Policy names, function signatures and grants are unchanged; the ledger functions are not touched. Deploy the app before applying it (SUPABASE-SETUP.md, section 3) |
| `20261210001300_expiry_reversal_integrity.sql` | Ledger order and the approved expiry and reversal rules (see "Expiry and reversals" below). `stamp_transactions.seq`: a number taken under the card lock by a trigger that locks the card on every insert and refuses a number not above the card's last one (sequence at `CACHE 1`, unique `(card_id, seq)`); existing rows are numbered from `created_at` and the migration stops if the ledger shows that order is wrong. `stamp_transactions.source` (`qr`/`phone`/`unknown` on stamps, filled for old stamps from the audit rows). Which reversed operations still count as a visit (`private.card_last_visit`, from `source`, used by `calculate_stamp_balance` and the owner's "last visit"). A pause does not use up the expiry days: `program_state_changes` (append-only, written by a trigger on `loyalty_programs`) and `private.inactivity_expired`. `award_stamp` (now `private.award_stamp_from`), `award_stamp_by_phone` and `redeem_reward` lock the live program `FOR SHARE`, and `redeem_reward` the reward, so a pause or a deactivation cannot pass an operation in progress. `reverse_stamp_transaction` records an operation older than the card's last expiry with delta 0 (`balance_effect: false`), first recording an expiry the ledger does not have yet; the delta check allows 0 only on a reversal. `admin_customer_detail` (adds `before_expiry`), `get_my_card` and `staff_recent_operations` (`without_qr` from `source`) order by `seq`. No ledger row is edited; signatures and grants are unchanged |
| `20261211001400_password_session_guard.sql` | HIGH-03 (H-1): staff and owner rights only for a password session. New `private.is_password_session()` (not executable by any API role): the access token's `amr` entries with the latest timestamp must all be `password`; a missing, empty or malformed claim answers false. `private.require_employee`, `private.is_employee` and `private.is_admin` now also require it, so a recovery-link, magic-link or OTP session of an employee account is refused by every `staff_*` and `admin_*` function, `award_stamp`, `award_stamp_by_phone`, `redeem_reward`, `reverse_stamp_transaction`, the owner branch of `rotate_card_qr_token` and every staff/owner policy; `employees_read` also asks `is_employee()` for the employee's own row. New `public.current_user_is_active_employee()`: true/false for the caller alone, for the password reset (`authenticated` and `service_role`, not `anon`). Signatures, owners and grants of the replaced functions are unchanged; customer functions and policies are not touched (see "Staff and owner rows above need a password session" below) |
| `20261211001500_blocked_customer_marketing_withdrawal.sql` | MEDIUM-04B: `withdraw_my_marketing_consent()` (the session's active or blocked customer withdraws marketing; withdrawal only, no arguments, `collection_method = 'customer_self_service'`, a `consent.marketing` audit row only when something changes; refused to anonymized customers, staff, the owner and users without a profile) and `my_marketing_consent()` (the caller's current choice as one boolean, null for anyone else), both for `authenticated` only. `set_marketing_consent` and `register_customer` keep their signatures and grants; they now lock the customer row before reading the current consent (`register_customer` did not on the re-registration path), check the customer's status again under that lock (`set_marketing_consent` refuses with `not_a_customer` once the customer is no longer active, `register_customer` with `customer_not_active`), and stamp consent rows with `clock_timestamp()` after the lock (see "Consent order"). `private.current_customer_id()` and RLS are unchanged (see CUSTOMER.md) |

`supabase/seed.sql` is for local development only (fictional customers and a draft program).

## Principles

1. **Balances are never stored.** A card's balance is the sum of `stamp_transactions.delta`.
2. **The ledger is append-only.** A trigger blocks `UPDATE` and `DELETE` on `stamp_transactions`, `reward_redemptions`, `consents` and `audit_logs`, even for the database owner. Mistakes are fixed with a `reversal` row that points to the original.
3. **Only the ledger functions write stamps and redemptions.** API roles have no `INSERT/UPDATE/DELETE` on any table.
4. **No commercial rule is assumed.** Every rule is a nullable column on `loyalty_programs` (NULL = rule not used) or a row in `rewards`. A program is created as `draft` and cannot become `active` without a stamp threshold, an approving owner, an approval time and at least one active reward.
5. **One location, one active program** (partial unique index).

## Tables

| Table | Purpose | Key constraints |
| --- | --- | --- |
| `employees` | Staff accounts linked 1:1 to Supabase Auth users | `role` admin/staff, `status` active/disabled |
| `customers` | Name, phone, optional email, status | phone unique and E.164 (`+40722123456`), email unique case-insensitive; `status` active/blocked/anonymized (see "Customer and card states") |
| `loyalty_programs` | The commercial rules | draft/active/paused; see below |
| `rewards` | What stamps buy | `required_stamps > 0`, optional `valid_from`/`valid_until` window, `is_active` |
| `loyalty_cards` | A customer's card | 64-hex random `qr_token` (unique, not readable by any API role), one `active` card per customer; `status` active/blocked/replaced |
| `stamp_transactions` | The ledger | type `earn`/`signup_bonus`/`redemption`/`reversal`/`expiry`; sign of `delta` must match type, and `delta` is 0 only on a reversal of an operation an expiry already took; `seq` orders a card's rows (unique per card); `source` on stamps only (`qr`, `phone`, `unknown`); unique `idempotency_key`; one `earn` per `(card, visit_reference)`; one `signup_bonus` per card; a transaction can be reversed only once |
| `reward_redemptions` | Each reward handed out | unique `redemption_reference` (`R-XXXXXXXXXX`), unique `idempotency_key`, linked 1:1 to its ledger row |
| `offers` | Promotions shown to customers (no logic yet) | optional time window |
| `consents` | Consent history per customer and purpose | append-only; the latest row per `(customer, purpose)` is the current state |
| `referrals` | Who brought whom (no logic yet) | a customer can be referred once, not by themselves |
| `program_state_changes` | When a program was live and its expiry rule then (1300) | append-only; one row per change, written by a trigger on `loyalty_programs`; read by the owner only |
| `audit_logs` | Who did what | written by the ledger functions and by triggers on `loyalty_programs`, `rewards`, `employees` |

All foreign keys are `ON DELETE RESTRICT` and indexed.

### Customer and card states

| Column = value | Means | Set by | Effect in the database |
| --- | --- | --- | --- |
| `customers.status = 'blocked'` | The customer is suspended | the owner, `admin_set_customer_status` (reason required, audit `customer.blocked` / `customer.unblocked`); reversible | `private.current_customer_id()` is null, so the customer reads nothing of their own (RLS, `get_my_card`); ledger and staff functions refuse (`customer_not_active`), also on an active card; `register_customer` refuses. Still answered: `my_customer_status`, `my_marketing_consent`, `withdraw_my_marketing_consent` (withdrawal only) |
| `loyalty_cards.status = 'blocked'` | One card is blocked; the customer stays active | no function today (SQL only) | Stamps and rewards on that card refuse (`card_not_active`); `register_customer` refuses (`card_not_active`) instead of issuing a new card. The customer keeps profile and consent access and `set_marketing_consent` |
| `customers.status = 'anonymized'` | Planned for erasure (GDPR.md) | nothing yet | Like no customer: `current_customer_id()` null, `my_marketing_consent()` null, `withdraw_my_marketing_consent()` and `register_customer` refuse. Rows are kept |

The card value `replaced` is allowed by the constraint, but no function sets it today. None of these states edits or deletes consent or ledger rows.

### Configurable rules (`loyalty_programs`)

| Column | Meaning | NULL / default |
| --- | --- | --- |
| `stamp_threshold` | Stamps for a full card (shown as progress) | required before activation |
| `signup_bonus_enabled`, `signup_bonus_stamps` | Free stamps when joining | off |
| `min_receipt_amount` | Minimum receipt for a stamp (RON) | no minimum |
| `stamp_inactivity_expiry_days` | Whole balance expires after N days without a visit; only days while the program is live count | never |
| `min_minutes_between_stamps` | Anti-fraud gap between two stamps on a card | no gap |
| `double_stamp_schedule` | `[{"dow":0-6,"start":"HH:MM","end":"HH:MM"}]`, local Bucharest time, 0 = Sunday; 2 stamps inside a window | `[]` |
| `approved_by`, `approved_at` | Owner approval | required before activation |

Reward rules (`required_stamps`, validity window, active flag) live on each `rewards` row.

## Functions

All raise errors whose message is a stable code (listed below), so the app can map them to Romanian messages.

### `calculate_stamp_balance(card_id) → integer`
Sum of the card's ledger, or 0 when the balance has expired: the program had an inactivity expiry and more live time than that passed since the card's last visit (`private.card_last_visit`, `private.inactivity_expired`; rules in "Expiry and reversals"). `SECURITY INVOKER`: callers only see what RLS lets them see (the ledger functions call it as the owner of the data). `award_stamp` records an `expiry` row for the whole balance when it finds it expired.

### `award_stamp(qr_token, idempotency_key, receipt_amount?, visit_reference?) → jsonb`
Caller: active `staff` or `admin`. Returns `{transaction_id, stamps_awarded, balance, duplicate}`.
Order of checks: employee → active program (locked `FOR SHARE`) → lock card → idempotency → receipt minimum → duplicate visit → time gap → record expiry if due → 1 or 2 stamps (`source` `qr`; `award_stamp_by_phone` writes `phone` through the same code, `private.award_stamp_from`) → audit.
Errors: `not_authorized`, `idempotency_key_required`, `program_not_active`, `card_not_found`, `card_not_active`, `customer_not_active`, `idempotency_key_reused`, `receipt_below_minimum`, `duplicate_visit`, `stamp_too_soon`.

### `redeem_reward(qr_token, reward_id, idempotency_key) → jsonb`
Caller: active `staff` or `admin`. Returns `{redemption_id, redemption_reference, balance, duplicate}`.
The reward must belong to the active program, be active and be inside its validity window. Locks the program (`FOR SHARE`), the card, then the reward (`FOR SHARE`), so a reward deactivated before it is read is refused. Writes a negative `redemption` ledger row and a `reward_redemptions` row in the same transaction.
Errors: as above plus `reward_not_available`, `insufficient_stamps`.

### `reverse_stamp_transaction(transaction_id, reason, idempotency_key) → jsonb`
Caller: active `admin` only. Returns `{transaction_id, balance, duplicate, balance_effect}`.
Adds a `reversal` row with the reason and the owner as author, and marks the original reversed (statistics and history skip it). Can reverse `earn`, `signup_bonus` and `redemption`. Usually the delta is the opposite one (a reward gives its stamps back) and it refuses a reversal that would make the balance negative. An operation written before the card's last `expiry` row (by `seq`) was already taken by that expiry: its reversal has delta 0 and `balance_effect: false`, so the balance and the stamps earned since stay, and no expired stamp comes back. If the balance has expired with no visit since, the ledger has no `expiry` row yet: the function records it first (as `award_stamp` would), so the reversal is a delta-0 one too. A retry with the key of an earlier reversal returns it, whatever happened since.
Errors: `not_authorized`, `reason_required`, `idempotency_key_required`, `transaction_not_found`, `idempotency_key_reused`, `not_reversible`, `already_reversed`, `balance_would_be_negative`.

### Expiry and reversals

Rules approved for the pilot (owner decisions D1–D3, December 2026), migration 1300. Tests: `tests/db/expiry-reversal.test.ts`.

**Last visit (D1).** The inactivity clock runs from the card's last visit: the newest stamp, signup bonus or reward on the card, with these reversed ones:

| Reversed operation | Counts as a visit | Why |
| --- | --- | --- |
| Reward | yes | the customer showed their QR or code at the counter |
| Stamp given with the QR (`source = 'qr'`) | yes | the customer's phone was at the counter |
| Stamp given by phone number (`source = 'phone'`) | no | nothing shows the customer was there |
| Stamp of unknown source (`source = 'unknown'`) | no | no evidence it was a visit |
| Signup bonus | no | not a visit (the app does not give one yet) |
| A stamp refused at the counter | no | no ledger row is written |

The balance and the owner's "last visit" (`admin_list_customers`) use the same function, `private.card_last_visit`. It reads only the ledger, so deleting or archiving `audit_logs` would not change a balance.

**Source of a stamp.** Every `earn` row has `source`, written by the function that gave it and, like the whole ledger, never changed: `qr` (`award_stamp`), `phone` (`award_stamp_by_phone`; the phone number is not stored there) or `unknown`. A stamp written any other way (a direct insert) gets `unknown`. Stamps written before 1300 take it from the audit rows: a `stamp.award_without_qr` row means `phone`, a `stamp.award` row without it means `qr` (`award_stamp` audited every stamp from the start), neither means `unknown`. Other row types have no source.

**A pause (D3).** Only time while a program is live counts towards the expiry. A pause (or a program back in draft) keeps each balance with exactly the days it had left; no stamps or rewards are given while paused (`program_not_active`); after the restart the days left continue. A balance that had expired before the pause stays expired, even if the rule later becomes longer or is removed (`award_stamp` records the expiry at the next visit). If the expiry rule is changed while the program is not live, it takes effect at the restart: balances still valid then get the whole new period, counted from the restart, not from their last visit. `program_state_changes` holds this history: the migration writes the starting state and a trigger on `loyalty_programs` adds a row whenever whether a program is live, or its expiry days, changes. Before the first row, the first row's state applies (how expiry worked before 1300). A change is recorded at the moment it took effect (`clock_timestamp()`, after the program lock), so it comes after every operation it waited for.

**Length of a day.** One day of the expiry rule is 24 hours (86 400 seconds) of live time, counted from the moment of the visit's ledger row. It is not a calendar day and does not depend on the database time zone: 30 days after a visit at 18:00 on 20 March is 19:00 on 19 April in Bucharest, because summer time starts in between (in autumn the same rule gives 17:00). Expiry is not shown as an hour anywhere; the app shows times in Europe/Bucharest (`tests/unit/admin.mocked.test.ts`).

**Reversing an operation an expiry already took (D2).** The original row is never edited or deleted. The reversal row has delta 0, the reason and the author; the operation stops counting in statistics (`private.counted_stamps`, `private.counted_redemptions`) and shows as reversed, while the balance stays what it is. The same applies when the balance has expired with no visit since: the reversal records the expiry, then a delta-0 reversal, and answers `balance_effect: false`. The owner's history marks such rows (`before_expiry`, also set for every row of a card whose balance has expired) and says so before confirming; the customer's card and the staff activity show "Corecție fără efect asupra soldului". Idempotency, one reversal per operation and the owner-only check are unchanged.

**Order.** For one card, rows are ordered by `seq`, which follows the order they were written under the card lock. `created_at` is the start of the writing transaction, so a transaction that started first but took the lock second has an earlier `created_at` than a row written before it. Reversals (`seq` of the expiry against the original) and every list of operations use `seq`.

The order is checked, not trusted to the sequence: the trigger compares the new number with the card's last one, under the card lock, and refuses the write (`ledger_order_violation`) if it is not higher. That catches a sequence cache above 1 (numbers handed out in blocks per session) or a sequence set back; the sequence is declared `CACHE 1` and a catalog test checks it; `(card_id, seq)` is unique.

**Rows written before 1300.** Their true order under the lock was never recorded, so it is rebuilt from what the data allows: `created_at`, then an `expiry` before the stamp of the same transaction (as `award_stamp` writes them), then `id`. The migration then checks every card: the running sum is never negative, it is exactly 0 right after each `expiry`, and a reversal comes after what it reverses. Every delta was non-zero before 1300, so any row placed on the wrong side of an expiry breaks the second rule. If a card fails, the migration stops with `ledger_order_unresolved` and lists the cards (in one transaction it changes nothing); nobody guesses an order. Limit: two rows with no expiry between them, from transactions that overlapped, may stay in start order instead of lock order; that changes only the display order, never a balance or a delta-0 decision.

### Concurrency and duplicates

- Each write function locks the card row (`SELECT … FOR UPDATE`) before reading the balance, so two operations on the same card run one after the other. A trigger on `stamp_transactions` takes the same lock for every insert, whoever writes it, and gives the row its `seq` while holding it (migration 1300).
- A stamp or a reward locks the live program `FOR SHARE` before the card (1300); `admin_set_program_status` locks it `FOR UPDATE`. Operations do not wait for each other, but a pause waits for an operation that already holds the program, and an operation that comes after a pause waits, finds no live program and writes nothing (`program_not_active`). `redeem_reward` also locks the reward `FOR SHARE`, so a deactivation (by the owner's function or any update of the row) and a redemption run one after the other.
- Lock order, the same on every path: the per-employee phone-lookup lock (phone stamps only) → program → card → reward. A pause takes only the program; a reversal takes the card, then the program's key share lock (foreign key), which a `FOR SHARE` holder does not block. Nothing takes them in the opposite order, so they cannot deadlock (tested with a reversal, a stamp and a pause at once).
- After taking the lock, the function checks the idempotency key again: a retry that waited for the lock returns the first result (`duplicate: true`).
- Unique indexes back this up: idempotency keys, one reversal per transaction, one earn per visit reference, one signup bonus per card.
- **Consent order (migration 1500).** A customer's current consent per purpose is the row with the latest `created_at` (then `id`). Every function that writes consent rows locks the customer row `FOR UPDATE` first (`register_customer`, `set_marketing_consent`, `withdraw_my_marketing_consent`; the owner's block and unblock update the same row) and stamps the row with `clock_timestamp()` after the lock. They check the customer's status again once the row is held: `set_marketing_consent` and `register_customer` refuse (`not_a_customer`, `customer_not_active`) a call that waited for the owner's block, so a blocked customer gets no new grant or profile withdrawal (`withdraw_my_marketing_consent` stays open to them). With `now()` (the transaction start) a call that started earlier but waited for the lock was written before the row it waited for, so a withdrawal could leave the earlier grant as the current choice. `audit_logs.created_at` stays `now()`: for simultaneous calls the audit order may differ from the consent order, and the consent rows are the reference. A future consent writer (for example an owner function for withdrawals received by email) must follow the same rule; a hand-written `INSERT` does not.
- Tests hold a transaction open and send a second call; they fail if the lock is removed (verified by removing it). They wait until PostgreSQL shows the second call waiting for a lock (`lockWaiters` in `tests/db/helpers.ts`), not for a fixed delay, so a slow machine does not make them pass or fail by chance.

## Security model

| Role | Tables | Functions |
| --- | --- | --- |
| `anon` (not signed in) | none | none |
| `authenticated`, not an employee or disabled | grant exists, RLS returns no rows | ledger functions raise `not_authorized` |
| active customer (phone verified, linked `customers` row) | own profile and consents; live program and its active rewards (card and ledger only through `get_my_card`) | `get_my_card`, `register_customer`, `set_marketing_consent`, `withdraw_my_marketing_consent`, `my_marketing_consent`, `my_customer_status`, `rotate_card_qr_token` (own card); ledger functions raise `not_authorized` |
| blocked customer | none | `my_customer_status`, `my_marketing_consent`, `withdraw_my_marketing_consent`; every other function refuses or returns nothing |
| `supabase_auth_admin` (Supabase Auth) | none | `private.hook_before_user_created` |
| active `staff` | own `employees` row; `loyalty_programs`, `rewards`, `offers`. No customer, card, ledger, redemption or referral rows (migration 1200): customer data reaches the counter only through the staff functions, masked | `calculate_stamp_balance` (returns 0 for cards staff cannot read), `award_stamp`, `redeem_reward`, `staff_card_preview`, `staff_find_customer`, `award_stamp_by_phone`, `staff_recent_operations` |
| active `admin` (owner) | all of `employees`, `customers`, `loyalty_cards` (except `qr_token`), `stamp_transactions`, `reward_redemptions`, `referrals`, the staff tables above, plus `consents`, `audit_logs` | the above plus `reverse_stamp_transaction`, `rotate_card_qr_token` (any card) and the `admin_*` functions (ADMIN.md) |
| `service_role` (secret key) | everything, bypasses RLS | all; the ledger functions still need an employee session |

**Staff and owner rows above need a password session** (migration 1400, HIGH-03): `private.require_employee`, `private.is_employee` and `private.is_admin`, and through them every staff and owner function and policy including the employee's own row, also check `private.is_password_session()`: the most recent entry of the access token's `amr` claim (latest timestamp, not list order; every entry with it) must be `password`, and a missing or malformed claim is refused. A session opened by a recovery link, a magic link or an OTP for an employee account therefore gets the "not an employee" row. Customer functions and policies use `current_customer_id()` and accept the customer's SMS session (`amr` `otp`) as before. For the recovery flow, `public.current_user_is_active_employee()` answers only true/false for the caller. MFA/TOTP for staff is not supported by this rule yet: a session whose last step is an MFA factor is refused ([AUTH.md](AUTH.md#password-reset-phase-8a-hardened-in-high-03)).

The ledger functions are `SECURITY DEFINER` and identify the caller with `auth.uid()`. The server must call them with the employee's own Supabase session (`lib/supabase/server.ts`), not the secret key. RLS helpers live in the `private` schema, which the Supabase API does not expose.

## Not in Phase 2 (decided later)

- The signup bonus: `register_customer` (Phase 4) does not award it yet; it needs an owner decision and an active program.
- Referral rewards and offers logic.
- GDPR erasure (anonymizing a customer while keeping the ledger).

## Tests

```bash
npm test
```

Runs `tests/db/*.test.ts` (and the unit tests) with Vitest against a real PostgreSQL 17 server started from the `embedded-postgres` package (data in `.pgdata-test/`, deleted afterwards). `tests/db/supabase-stub.sql` recreates what Supabase provides (API roles, `auth.uid()`, `auth.jwt()`, default privileges) so RLS and grants are tested as they will run. Each test gets a fresh copy of the migrated database.

Not covered by the local tests: Supabase-specific behaviour beyond the stub (PostgREST, real JWTs). Run the migrations on a Supabase development project before going live.

## Applying to Supabase

With the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started):

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push        # applies supabase/migrations
```

Never run `supabase/seed.sql` against production.
