# Owner dashboard (`/admin`)

For the owner of Cannoleria Titulescu (employee role `admin`). Same visual language as the staff and customer screens (DESIGN.md); left rail on desktop, header with section tabs on phones and tablets. Direction notes: `.impeccable/surfaces/src-app-admin-page-tsx.md`.

## Sections

| Route | What the owner does | Database (migration 900) |
| --- | --- | --- |
| `/admin` | Program lifecycle card (Ciornă → Reguli → Recompense → Aprobare → Activ) with the next step, four figures with definitions, last 14 days of stamps, recent activity | `admin_overview`, `admin_analytics`, `staff_recent_operations` |
| `/admin/program` | Enter the rules (empty = rule not used, shown as "Neconfigurat"), save the draft, approve and activate, pause, resume, back to draft | `admin_get_program`, `admin_save_program`, `admin_set_program_status` |
| `/admin/recompense` | Add, edit, activate and deactivate rewards; see how often each was given and the last 50 redemptions (date, customer as first name + initial, employee, cost recorded at the time) | `admin_list_rewards`, `admin_list_redemptions`, `admin_save_reward`, `admin_set_reward_active` |
| `/admin/clienti`, `/admin/clienti/[id]` | Search by name or phone (07… or +407…), filter by status, open a profile: balance, last 100 ledger entries, marketing choice (read-only); block / unblock (reason required to block) and a new QR code, each confirmed first; history of blocks and code changes; **reverse** a stamp, signup bonus or reward from the history (reason required, confirmed first) | `admin_list_customers`, `admin_customer_detail` (with transaction ids since migration 1100), `admin_set_customer_status`, `rotate_card_qr_token`, `admin_customer_events`, `reverse_stamp_transaction` |
| `/admin/angajati` | See staff with email, role, status and activity; link a new account; disable or re-enable | `admin_list_employees`, `admin_provision_employee`, `admin_set_employee_status` |
| `/admin/analize` | 7/30/90 days or a custom range: registrations, active customers, stamps, rewards per day, operations per employee | `admin_analytics` |

## Rules the database enforces

- **Blocking a customer** (Phase 8A) stops every loyalty operation: the ledger and staff functions refuse customers that are not active. The ledger and balance stay; unblocking restores them as they were. An anonymized customer cannot be changed. Blocks, unblocks and QR rotations are audited (who, when, reason) and shown in the profile without any token.
- **Reversing an operation** (Phase 8B.7): "Anulează" appears only on stamps, signup bonuses and rewards not yet reversed. It needs a reason (3–300 characters) and a confirmation; the database appends a `reversal` row with the opposite delta, keeps the original row unchanged, refuses a second reversal, a reversal of a reversal or of an expiry, and a reversal that would make the balance negative (reverse the reward first), and writes `stamp.reverse` to the audit log. The browser keeps one idempotency key per confirmation, so a double click or a retry reverses once. A reversed reward gives its stamps back; the redemption stays in the list, marked "Anulată".
- **New QR code**: one rotation per card per minute (also against two requests at once); the old code stops working at once.
- **Password reset for staff**: "Trimite link pentru parolă nouă" in `/admin/angajati` sends Supabase's recovery email to the address stored for that employee. The owner never sees or sets a password.

- Every `admin_*` function checks an **active** owner in the database (`private.require_employee(['admin'])`); staff, disabled owners, customers and anonymous callers are refused (tested). Server Actions check the role again and validate input with Zod; pages call `requireEmployee(["admin"])`.
- API roles still have **no direct write access** to configuration tables (tested): the functions are the only write path.
- **The owner chooses every commercial value.** Nothing is pre-filled except the program name. Bounds in the functions (threshold 1–100, receipt 0–100 000 lei, expiry 1–3650 days, minutes 1–1440, bonus below the threshold, reward cost 1–1000) are input sanity limits, not rules.
- **Rules and rewards change only in draft.** A live program goes pause → back to draft (approval cleared) → edit → approve and activate. Deactivating a reward is allowed at any time except the last active one of a live program.
- **Activation** needs a threshold, at least one active reward and no other active program; it records the approver (`approved_by`, `approved_at`) and writes `program.approved` to the audit log with the rules. The migration 100 constraints and reward trigger still apply underneath.
- **Optimistic locking:** program saves and status changes send the `updated_at` the owner saw; a stale page gets "modificat între timp".
- **Redeemed rewards keep their name and cost.** Changing either on a reward that was given at least once is refused; make a new reward and deactivate the old one.
- **Employees:** linking needs an existing Supabase Auth account with an email; migration 700 refuses phone-only and customer accounts; an account already linked is refused. The owner cannot disable themself; two owners disabling each other at once cannot leave zero active owners (the second call rechecks its own status after the lock; tested). Disabling takes effect on the next request.
- **Customers:** no QR token is returned anywhere; balances come from the ledger and cannot be edited; opening a profile writes `customer.viewed` to the audit log. Marketing consent is shown, never changed.
- **Audit:** program, reward and employee rows are audited by the existing triggers (old and new values, actor); approvals, provisioning and profile views get explicit entries.

## Metric definitions

| Figure | Definition |
| --- | --- |
| Clienți înscriși | Customer accounts with status `active` |
| Clienți activi | Customers with at least one visit stamp (given by an employee) that was not reversed, in the period |
| Ștampile | `earn` + `signup_bonus` rows not later reversed, summed |
| Recompense date | Redemptions whose ledger row was not reversed |
| Days | Europe/Bucharest calendar days; a range is at most 366 days |

Not calculated (no data in the app): sales value, cohort retention, effect of offers.

## Adding an employee

1. Supabase: **Authentication → Users → Add user → Create new user** (email, strong password, auto-confirm). Not "Invite user".
2. `/admin/angajati` → "Adaugă un angajat": the same email, display name and role.
3. Hand the password over in person. The employee signs in at `/login`.

## Not built (and why)

- **Offers / promotions:** `public.offers` exists but nothing in the ledger uses it, so a screen would promise something that has no effect. Needed first: the owner's decision on what an offer does (extra stamps, a product, a window), then ledger support and tests.
- **Settings:** no stored business settings exist; the business name and legal texts are code/placeholder content.
- **Double stamps, referrals:** commercial rules that need the owner's decision; `double_stamp_schedule` stays empty.
- **Customer blocking, correction, export, anonymization (GDPR):** not implemented safely yet; requests go to the contact address in the privacy notice and are handled manually by the database owner.
- **Password change and role change in the UI:** role changes are still SQL (`update public.employees set role = …`, audited); a password change screen is still to be built.

## Tests

| File | Kind | Covers |
| --- | --- | --- |
| `tests/db/admin.test.ts` | **Database** (PostgreSQL 17) | every function refused to staff, disabled owners, customers, anonymous; no direct writes; draft creation, invalid values, stale saves; activation prerequisites, approver, audit; locked live rules and the draft cycle; reward validation, redeemed-reward lock, deactivation guard; provisioning (unknown, invalid, duplicate, customer account); disable/enable with immediate effect, self-disable, concurrent owners; customer search (name, 07…, digits, status, literal wildcards), no QR tokens, detail with reversals and consent, audited view; aggregation minus reversals, empty states, Bucharest day boundary, range validation |
| `tests/db/owner-reversal.test.ts` | **Database** | transaction ids in the owner's profile only (staff and other customers never see them); reversal refused to customers, disabled owners, anonymous; signup bonus reversible, expiry and reversal not; reused key refused; original row unchanged, no direct update/delete, audit metadata. Base cases (success, reason, twice, concurrent, negative balance, idempotent retry, staff refused) stay in `redeem-reverse.test.ts` |
| `tests/unit/admin.mocked.test.ts` | **Mocked** Supabase | redirects for anonymous/staff, database `not_authorized`, Zod validation before any call, NULL for unused rules, Bucharest validity days, provisioning messages, lifecycle steps, empty chart, range error |

Not testable locally: real Supabase Auth sign-in of the owner, creating Auth users, PostgREST behavior (`tests/integration` stays skipped until a project is configured).
