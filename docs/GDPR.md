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
| `marketing` | Separate checkbox, **unchecked by default**; or the profile page | no |

- Joining never implies marketing consent: the two are separate fields, separate rows and separate code paths, covered by tests.
- Marketing can be withdrawn at any time on `/card/profil`; withdrawal adds a `revoked` row. The current state is the latest row; no row means no consent.
- Versions are currently `draft-2026-11` (`src/lib/registration.ts`). When a text changes, change its version; new acceptances are recorded with the new version.
- _[DE DECIS]_ Legal basis for each purpose (e.g. contract for the program, consent for marketing). Recording `privacy_notice` as "granted" only means it was acknowledged, not that processing relies on consent.

## Minimization and access

- Only name and mobile are required; email is optional.
- A customer can see only their own profile, card, ledger and consents (RLS, tested). They cannot change balances, status or consent rows directly.
- Employees can read customer data needed to serve them; only the owner (admin) sees consents and audit logs.
- The QR code contains a random token only, no personal data.

## Processors and transfers _[DE VERIFICAT]_

- **Supabase** (database, authentication): choose an EU region (e.g. Frankfurt) when creating the project. Sign the Supabase DPA.
- **SMS provider** (e.g. Twilio): receives the phone number and the code. Check its data location and DPA.
- **Vercel** (hosting): request logs may include IP addresses. Choose the EU region (`fra1`).

## Data subject rights

| Right | Current support |
| --- | --- |
| Access | Customer sees profile, card, history and consents in the app; a full export is manual (SQL) |
| Rectification | Manual by the owner; no self-service editing yet |
| Erasure | Manual; no anonymization function yet. The ledger is append-only, so erasure must anonymize the customer row (`status = 'anonymized'`, clear name/phone/email) rather than delete it; deleting the Auth user unlinks the profile (`on delete set null`). **To be built and approved before launch.** |
| Withdraw marketing consent | Self-service on `/card/profil` |
| Objection, restriction, portability | Manual |

The contact address for requests is a placeholder on `/card/profil`: _[DE COMPLETAT]_.

## Retention _[DE DECIS]_

No automatic deletion yet. To decide: how long inactive customers are kept, how long consent history and audit logs are kept (they may need to outlive the customer as proof), and Supabase Auth log retention.

## Open items before launch

1. Approved texts for `/termeni` and `/confidentialitate`, with version numbers.
2. Legal basis per purpose and retention periods.
3. Contact address for data requests.
4. Anonymization procedure (and function) for erasure requests.
5. DPAs with Supabase, the SMS provider and Vercel; EU regions.
6. Marketing messages are out of scope here; any future sending must check the latest `marketing` consent row first.
