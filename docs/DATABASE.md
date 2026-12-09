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
| `20261208001100_owner_reversal.sql` | Phase 8B.7: `admin_customer_detail` also returns each ledger row's `id` (owner only, same signature and grants), so the profile screen can call `reverse_stamp_transaction`; nothing else changes |
| `20261208001000_pre_pilot.sql` | Phase 8A: `rotate_card_qr_token` gets a one-minute repeat guard and records who rotated; `admin_set_customer_status` (owner block/unblock, reason required to block, audited), `admin_customer_events`, `my_customer_status` |
| `20261209001200_staff_data_minimisation.sql` | Security fix after the independent audit (HIGH-01, HIGH-02): the read policies on `customers`, `loyalty_cards`, `stamp_transactions`, `reward_redemptions` and `referrals` let only the owner through (they let every active employee through before); `employees_read` = own active row or the owner. `award_stamp_by_phone`: E.164 check, the phone-lookup limit shared with `staff_find_customer`, a `customer.lookup` audit row for every attempt; the stamp and its audit row run in a subtransaction, so a refusal comes back as `{"error": code}` and any other error as `{"error": "stamp_failed"}`, with nothing written but the lookup row (an exception would roll that back too). `staff_find_customer` likewise returns a replaced or blocked card or a blocked customer as `{"error": code}` (only the code), so that lookup row is kept and counted. Both phone functions check the limit through `private.phone_lookup_allowed`: a per-employee advisory lock before counting, so an employee's simultaneous calls cannot pass the limit together; over the limit they answer `{"error": "lookup_rate_limited"}` and record a `customer.lookup_rate_limited` row (not counted, at most one per employee per minute). Policy names, function signatures and grants are unchanged; the ledger functions are not touched. Deploy the app before applying it (SUPABASE-SETUP.md, section 3) |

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
| `customers` | Name, phone, optional email, status | phone unique and E.164 (`+40722123456`), email unique case-insensitive |
| `loyalty_programs` | The commercial rules | draft/active/paused; see below |
| `rewards` | What stamps buy | `required_stamps > 0`, optional `valid_from`/`valid_until` window, `is_active` |
| `loyalty_cards` | A customer's card | 64-hex random `qr_token` (unique, not readable by any API role), one `active` card per customer |
| `stamp_transactions` | The ledger | type `earn`/`signup_bonus`/`redemption`/`reversal`/`expiry`; sign of `delta` must match type; unique `idempotency_key`; one `earn` per `(card, visit_reference)`; one `signup_bonus` per card; a transaction can be reversed only once |
| `reward_redemptions` | Each reward handed out | unique `redemption_reference` (`R-XXXXXXXXXX`), unique `idempotency_key`, linked 1:1 to its ledger row |
| `offers` | Promotions shown to customers (no logic yet) | optional time window |
| `consents` | Consent history per customer and purpose | append-only; the latest row per `(customer, purpose)` is the current state |
| `referrals` | Who brought whom (no logic yet) | a customer can be referred once, not by themselves |
| `audit_logs` | Who did what | written by the ledger functions and by triggers on `loyalty_programs`, `rewards`, `employees` |

All foreign keys are `ON DELETE RESTRICT` and indexed.

### Configurable rules (`loyalty_programs`)

| Column | Meaning | NULL / default |
| --- | --- | --- |
| `stamp_threshold` | Stamps for a full card (shown as progress) | required before activation |
| `signup_bonus_enabled`, `signup_bonus_stamps` | Free stamps when joining | off |
| `min_receipt_amount` | Minimum receipt for a stamp (RON) | no minimum |
| `stamp_inactivity_expiry_days` | Whole balance expires after N days without a visit | never |
| `min_minutes_between_stamps` | Anti-fraud gap between two stamps on a card | no gap |
| `double_stamp_schedule` | `[{"dow":0-6,"start":"HH:MM","end":"HH:MM"}]`, local Bucharest time, 0 = Sunday; 2 stamps inside a window | `[]` |
| `approved_by`, `approved_at` | Owner approval | required before activation |

Reward rules (`required_stamps`, validity window, active flag) live on each `rewards` row.

## Functions

All raise errors whose message is a stable code (listed below), so the app can map them to Romanian messages.

### `calculate_stamp_balance(card_id) → integer`
Sum of the card's ledger. Returns 0 when the active program has an inactivity expiry and the last visit (earn, signup bonus or redemption) is older than that. `SECURITY INVOKER`: callers only see what RLS lets them see. While no program is active, no expiry is applied.

### `award_stamp(qr_token, idempotency_key, receipt_amount?, visit_reference?) → jsonb`
Caller: active `staff` or `admin`. Returns `{transaction_id, stamps_awarded, balance, duplicate}`.
Order of checks: employee → active program → lock card → idempotency → receipt minimum → duplicate visit → time gap → record expiry if due → 1 or 2 stamps → audit.
Errors: `not_authorized`, `idempotency_key_required`, `program_not_active`, `card_not_found`, `card_not_active`, `customer_not_active`, `idempotency_key_reused`, `receipt_below_minimum`, `duplicate_visit`, `stamp_too_soon`.

### `redeem_reward(qr_token, reward_id, idempotency_key) → jsonb`
Caller: active `staff` or `admin`. Returns `{redemption_id, redemption_reference, balance, duplicate}`.
The reward must belong to the active program, be active and be inside its validity window. Writes a negative `redemption` ledger row and a `reward_redemptions` row in the same transaction.
Errors: as above plus `reward_not_available`, `insufficient_stamps`.

### `reverse_stamp_transaction(transaction_id, reason, idempotency_key) → jsonb`
Caller: active `admin` only. Returns `{transaction_id, balance, duplicate}`.
Adds a `reversal` row with the opposite delta. Can reverse `earn`, `signup_bonus` and `redemption` (giving the stamps back). Refuses if it would make the balance negative.
Errors: `not_authorized`, `reason_required`, `idempotency_key_required`, `transaction_not_found`, `idempotency_key_reused`, `not_reversible`, `already_reversed`, `balance_would_be_negative`.

### Concurrency and duplicates

- Each write function locks the card row (`SELECT … FOR UPDATE`) before reading the balance, so two operations on the same card run one after the other.
- After taking the lock, the function checks the idempotency key again: a retry that waited for the lock returns the first result (`duplicate: true`).
- Unique indexes back this up: idempotency keys, one reversal per transaction, one earn per visit reference, one signup bonus per card.
- Tests hold a transaction open and send a second call; they fail if the lock is removed (verified by removing it).

## Security model

| Role | Tables | Functions |
| --- | --- | --- |
| `anon` (not signed in) | none | none |
| `authenticated`, not an employee or disabled | grant exists, RLS returns no rows | ledger functions raise `not_authorized` |
| active customer (phone verified, linked `customers` row) | own profile and consents; live program and its active rewards (card and ledger only through `get_my_card`) | `get_my_card`, `register_customer`, `set_marketing_consent`, `rotate_card_qr_token` (own card); ledger functions raise `not_authorized` |
| `supabase_auth_admin` (Supabase Auth) | none | `private.hook_before_user_created` |
| active `staff` | own `employees` row; `loyalty_programs`, `rewards`, `offers`. No customer, card, ledger, redemption or referral rows (migration 1200): customer data reaches the counter only through the staff functions, masked | `calculate_stamp_balance` (returns 0 for cards staff cannot read), `award_stamp`, `redeem_reward`, `staff_card_preview`, `staff_find_customer`, `award_stamp_by_phone`, `staff_recent_operations` |
| active `admin` (owner) | all of `employees`, `customers`, `loyalty_cards` (except `qr_token`), `stamp_transactions`, `reward_redemptions`, `referrals`, the staff tables above, plus `consents`, `audit_logs` | the above plus `reverse_stamp_transaction`, `rotate_card_qr_token` (any card) and the `admin_*` functions (ADMIN.md) |
| `service_role` (secret key) | everything, bypasses RLS | all; the ledger functions still need an employee session |

The ledger functions are `SECURITY DEFINER` and identify the caller with `auth.uid()`. The server must call them with the employee's own Supabase session (`lib/supabase/server.ts`), not the secret key. RLS helpers live in the `private` schema, which the Supabase API does not expose.

## Not in Phase 2 (decided later)

- The signup bonus: `register_customer` (Phase 4) does not award it yet; it needs an owner decision and an active program.
- Referral rewards and offers logic.
- GDPR erasure (anonymizing a customer while keeping the ledger).

## Tests

```bash
npm test
```

Runs `tests/db/*.test.ts` (and the unit tests) with Vitest against a real PostgreSQL 17 server started from the `embedded-postgres` package (data in `.pgdata-test/`, deleted afterwards). `tests/db/supabase-stub.sql` recreates what Supabase provides (API roles, `auth.uid()`, default privileges) so RLS and grants are tested as they will run. Each test gets a fresh copy of the migrated database.

Not covered by the local tests: Supabase-specific behaviour beyond the stub (PostgREST, real JWTs). Run the migrations on a Supabase development project before going live.

## Applying to Supabase

With the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started):

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push        # applies supabase/migrations
```

Never run `supabase/seed.sql` against production.
