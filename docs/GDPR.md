# Personal data and consent (GDPR)

Technical summary for the owner and their legal advisor. **It is not legal advice and contains no approved legal text.** Items marked _[DE DECIS]_ must be decided by the owner / legal advisor.

## Data collected

| Data | Where | Required | Why |
| --- | --- | --- | --- |
| Name | `customers.full_name` | yes | Greet the customer, identify them at the counter |
| Mobile number (E.164) | `customers.phone_e164`, Supabase `auth.users.phone` | yes | Account identity, verified by SMS code |
| Email | `customers.email` | no | Optional contact |
| Stamps, redemptions | `stamp_transactions`, `reward_redemptions` | generated | Run the loyalty program |
| Consent history | `consents` | generated | Proof of what the customer accepted and when |
| Actions log | `audit_logs` | generated | Security and accountability |
| Session data | Supabase Auth (sessions, IP in Auth logs) | generated | Sign-in |

Not collected: date of birth, address, gender, payment data, location.

## Consents and acknowledgements

Stored in `consents` (append-only: never updated or deleted) with `purpose`, `text_version`, `status` (`granted` / `revoked`), `collection_method` and timestamp.

| Purpose | When | Required to join |
| --- | --- | --- |
| `program_terms` | Registration checkbox (one box with the privacy notice) | yes |
| `privacy_notice` | Same checkbox: records that the notice was shown and read | yes |
| `marketing` | Separate checkbox, **unchecked by default**; or the profile page. Withdrawal only: the suspended-card page | no |

- Joining never implies marketing consent: the two are separate fields, separate rows and separate code paths, covered by tests.
- Marketing can be withdrawn at any time on `/card/profil`; withdrawal adds a `revoked` row. The current state is the latest row; no row means no consent.
- A customer blocked by the owner can still withdraw (never grant) on `/card/suspendat` (`withdraw_my_marketing_consent`, migration 1500). The row is recorded with `collection_method = 'customer_self_service'`, whatever the customer's status at that moment, so a customer unblocked while the page was open can still use it.
- `collection_method` values in use: `web_form` (registration), `customer_profile` (profile page), `customer_self_service` (withdrawal from the suspended-card page). The column only checks the format; there is no list in the database.
- Versions are currently `draft-2026-11`. The database decides them (`private.consent_text_versions`) and refuses any other version, so a caller cannot record a version it chose. When a text changes, update the version in that table and in `src/lib/registration.ts` (a test keeps them equal); new acceptances are recorded with the new version, older rows keep theirs.
- Withdrawal never edits or deletes the earlier grant: it appends a `revoked` row. Update and delete on `consents` are blocked by a trigger, even for the database owner (tested). A customer can only change their own consent (`set_marketing_consent` and `withdraw_my_marketing_consent` use the session, not an id).
- _[DE DECIS]_ Legal basis for each purpose (e.g. contract for the program, consent for marketing). Recording `privacy_notice` as "granted" only means it was acknowledged, not that processing relies on consent.

## Minimization and access

- Only name and mobile are required; email is optional.
- A customer can see only their own profile, card, ledger and consents (RLS + `get_my_card()`, tested). Their ledger view has no employee ids, receipt amounts or visit references. They cannot change balances, status or consent rows directly.
- Staff see only what the counter needs, through database functions: first name + initial, last 3 phone digits, card number, balance. They cannot read the customer tables directly (migration 1200). The owner (admin) reads customer data, consents and audit logs.
- The QR code contains a random token only, no personal data. Tokens cannot be listed through the API, and a card's token can be replaced (`rotate_card_qr_token`).
- Registration does not reveal whether an email belongs to another customer (it is simply not saved).

## Processors and transfers _[DE VERIFICAT]_

- **Supabase** (database, authentication): choose an EU region (e.g. Frankfurt) when creating the project. Sign the Supabase DPA.
- **SMS provider** (e.g. Twilio): receives the phone number and the code. Check its data location and DPA.
- **Vercel** (hosting): request logs may include IP addresses. Choose the EU region (`fra1`).

## Data subject rights

| Right | Current support |
| --- | --- |
| Access | Customer sees profile, card, history and consents in the app; a full export is manual (SQL) |
| Rectification | Manual by the owner; no self-service editing yet |
| Erasure | Manual; no anonymization function yet (see below). **To be built and approved before launch.** |
| Withdraw marketing consent | Self-service on `/card/profil` (active customer, card blocked or not); on `/card/suspendat` for a blocked customer (withdrawal only) |
| Objection, restriction, portability | Manual |

The contact address for requests is a placeholder on `/card/profil`: _[DE COMPLETAT]_. The suspended-card page shows no contact address until a real one is configured.

### Account and card states

Three different states; they are not interchangeable. Technical behaviour (implemented and tested):

| State | Who sets it | Marketing consent | Card, ledger, profile in the app |
| --- | --- | --- | --- |
| `customers.status = 'blocked'` (customer suspended) | The owner (`admin_set_customer_status`, reason required, audited); reversible | Can withdraw on `/card/suspendat`; cannot grant. A block does not change the consent rows | Nothing: the customer sees only `/card/suspendat` (no card, balance, history or consent history) |
| `loyalty_cards.status = 'blocked'` (one card blocked, customer active) | No app function today (database only) | Grant and withdraw on `/card/profil`, as before | Profile and consent history visible; no stamps or rewards on that card |
| `customers.status = 'anonymized'` | Nobody yet: planned for erasure (see below), no function exists | None in the app: the withdrawal function refuses, the current choice reads as unknown | Treated as no customer profile |

To be confirmed by the owner or the legal advisor (not decided by the code):
- _[DE DECIS]_ Whether a block should also stop marketing sends. Today it does not change consent; any future sending must check the latest `marketing` row and decide separately whether blocked customers are excluded.
- _[DE VERIFICAT]_ Whether withdrawal from the suspended-card page is enough for a blocked customer, or whether they also need self-service access to a copy of their data (today: manual, checklist below).
- _[DE DECIS]_ Whether anonymization must first record a marketing withdrawal for customers who had granted it.
- _[DE DECIS]_ Stamps can expire by inactivity while a customer is blocked (the block does not pause expiry, unlike a program pause). The suspended-card page no longer says stamps are kept; decide what the customer should be told.

### Request handling checklist

For every request: log the date received, verify the requester, answer within the legal deadline _[DE VERIFICAT: termenul aplicabil, de regulă o lună]_, and keep a note of what was done (no personal data in the note beyond the customer id).

**Identity check (all requests).** The safest proof is a sign-in on `/card/intrare` with the SMS code, then the request from `/card/profil`. For requests by email or at the counter: _[DE DECIS]_ what counts as proof (e.g. an SMS code sent by staff to the registered number). Never answer to a phone number or email other than the one on file.

**Access / copy of data**
- [ ] Find the customer: `select * from public.customers where phone_e164 = '+40…';`
- [ ] Collect: profile row, cards (without `qr_token`), `stamp_transactions` and `reward_redemptions` of those cards, `consents`, `audit_logs` where `target_id` is the customer or one of the cards.
- [ ] Remove other people's data before sending (employee ids and names on ledger rows: _[DE DECIS]_ whether to include the employee display name or nothing).
- [ ] Mention the processors that hold data (Supabase Auth: phone, sign-in times, IPs; SMS provider: phone and messages).

**Data export (portability)**
- [ ] Same data as above, in a machine-readable format (JSON or CSV). _[DE DECIS]_ whether portability applies (it depends on the legal basis).
- [ ] Send through a channel tied to the verified identity; no attachments to unverified addresses.

**Correction**
- [ ] Name or email: owner updates `customers` with SQL (no self-service yet). Email must stay unique.
- [ ] Phone number change: it is the account identity. _[DE DECIS]_ procedure (new registration + owner merge, or Supabase Auth phone change with OTP to the new number). Do not edit `phone_e164` without updating the Auth user, or sign-in breaks.
- [ ] Ledger rows are never edited; wrong stamps are fixed with a reversal (`reverse_stamp_transaction`).

**Marketing consent withdrawal**
- [ ] Self-service on `/card/profil`, or `/card/suspendat` for a blocked customer (appends `revoked`).
- [ ] If received by other means: record it the same day. _[DE DECIS / DE CONSTRUIT]_: an owner function that appends a `revoked` row with `collection_method` such as `owner_request` (today only the customer can call `set_marketing_consent` or `withdraw_my_marketing_consent`; a direct SQL insert as owner is possible but not audited, and it would also skip the customer-row lock that keeps consent rows in order, DATABASE.md "Consent order").
- [ ] Before any marketing send (future): check the latest `marketing` row, not a cached list.

**Account deletion or anonymization**
- [ ] **Do not delete rows.** The ledger and redemptions are append-only and may be needed as accounting or fraud evidence _[DE VERIFICAT cu contabilul / consilierul juridic]_; `consents` is the proof of what was accepted.
- [ ] Planned approach, to be reviewed before it is built: set `customers.status = 'anonymized'`, replace `full_name`, clear `email`, replace `phone_e164` with a non-routable placeholder, block or replace the card, delete the Supabase Auth user (the profile is unlinked by `on delete set null`), keep ledger and consent rows linked to the anonymized id.
- [ ] Open questions: what replaces the phone (unique, format-checked column); whether consent rows must be kept after erasure and for how long; whether stamps are forfeited.
- [ ] Not implemented: no irreversible deletion or anonymization function exists, on purpose.

**Retention (when decided)**
- [ ] Apply the periods below with a reviewed, scheduled job; never by hand-written deletes in production.

## Retention _[DE DECIS]_

No automatic deletion yet. To decide _[DE DECIS]_:
- how long inactive customers are kept before anonymization;
- how long consent history is kept (it may need to outlive the customer as proof);
- how long the ledger and audit logs are kept (accounting / fraud evidence);
- Supabase Auth log retention (plan dependent) and SMS provider log retention;
- how long manual request notes are kept.

## Open items before launch

1. Approved texts for `/termeni` and `/confidentialitate`, with version numbers.
2. Legal basis per purpose and retention periods.
3. Contact address for data requests.
4. Anonymization procedure (and function) for erasure requests, after the ledger / accounting review above.
5. DPAs with Supabase, the SMS provider and Vercel; EU regions.
6. Marketing messages are out of scope here; any future sending must check the latest `marketing` consent row first.
7. Identity-check procedure for requests not made from the signed-in profile.
8. Allowed SMS destination countries (SMS cost abuse, see CUSTOMER.md).
