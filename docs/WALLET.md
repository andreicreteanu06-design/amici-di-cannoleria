# Apple Wallet and Google Wallet: implementation specification (not built)

**Status:** nothing is implemented, no credentials exist, and neither integration works. This is the plan for a later phase. Check every API detail against Apple's and Google's current documentation when building it; names below are the documented concepts, not tested code.

## What the app already has

- One active card per customer (`loyalty_cards`), identified by `id` and shown with the display number `upper(left(replace(id::text,'-',''),8))`.
- The QR code encodes the card's 64-hex `qr_token`. The customer gets it only through `get_my_card()` (own card, own session); no API role can read the column. `rotate_card_qr_token()` replaces it and the old code stops working at once.
- Balance = sum of the append-only ledger (`calculate_stamp_balance`), rewards from the live program. The customer card page renders all of this on the server.

A Wallet pass would be a second way to show the same QR code, with the balance next to it. It must never become a second source of truth: the server stays the only place where stamps and rewards happen.

## Shared design decisions (owner / client)

- [ ] Pass design: logo, colours (existing palette only), fields shown (name, card number, balance of N, next reward).
- [ ] Whether the pass carries the same QR token as the web card. Yes is simpler; then every rotation must update the pass, or the pass shows a dead code until it refreshes.
- [ ] Who pays and owns the developer accounts (Apple Developer Program membership; Google Pay & Wallet Console issuer account). They belong to the client, like Supabase.

## Apple Wallet (PassKit)

| Piece | What it is | Where it lives |
| --- | --- | --- |
| Pass type | `storeCard` (loyalty) | `pass.json` |
| Pass Type ID + certificate | Created in the Apple Developer account; signs every pass and authenticates push | server secret (never in the browser or the repo) |
| Apple WWDR intermediate certificate | Part of the signature chain | server |
| Package | `.pkpass` = zip of `pass.json`, images, `manifest.json` (file hashes) and a detached PKCS #7 `signature` | built per request |
| Barcode | QR with the card's `qr_token` as message (decision above) | `pass.json` |
| Serial number | the card `id` | `pass.json` |
| Updates | `webServiceURL` + per-pass `authenticationToken`; Apple devices call our web service to register, list updated serials and fetch the latest pass; we notify devices through APNs with an empty push | Route Handlers + a new table |

App work:
1. Route Handler `GET /api/wallet/apple` (customer session required, reads `get_my_card()`), builds and signs the pass, returns `application/vnd.apple.pkpass`. "Adaugă în Apple Wallet" button on `/card` (official badge).
2. PassKit web service endpoints (register / unregister device, updated serials, latest pass, log) under `/api/wallet/apple/v1/...`, authenticated with the pass's token.
3. Migration: `wallet_registrations` (device library id, push token, pass serial, created_at), RLS on, no API-role access; written only by the web service through a SECURITY DEFINER function.
4. Push on change: after a stamp, redemption, reversal, expiry or QR rotation, send APNs pushes for that card's devices. Needs a background step (a database webhook or job), since the ledger functions must not call out to Apple.

## Google Wallet

| Piece | What it is | Where it lives |
| --- | --- | --- |
| Issuer account | Google Pay & Wallet Console; starts in demo mode, production needs Google's approval | client's Google account |
| Google Cloud project + service account | Wallet API enabled; the service account (key JSON) is added as a user of the issuer | server secret |
| Loyalty Class | One per program: program name, logo, issuer name, review status | created once through the API |
| Loyalty Object | One per card: class id, account id (card `id`), account name, barcode (`QR_CODE`, the `qr_token`), loyalty points (balance) | created/updated through the API |
| Save flow | A signed JWT (service account key) holding the object, opened as a "Save to Google Wallet" link | `/card` button |
| Updates | PATCH the Loyalty Object when the balance or token changes | background step, as for Apple |

App work:
1. Script or admin action to create the Loyalty Class once per project (dev, then prod).
2. Route Handler `GET /api/wallet/google` (customer session required): upserts the Loyalty Object for the customer's card and redirects to the signed save link.
3. Same change trigger as Apple: patch the object after ledger changes and rotations.

## Security notes for that phase

- These are the first server secrets the production app would need (Apple pass certificate and key, Google service account key). Keep them in Vercel server environment variables only, never `NEXT_PUBLIC_`, never in the repo; rotate on staff changes.
- Wallet endpoints never take a card id from the browser: they use the signed-in customer's own card (or, for PassKit callbacks, the pass's own authentication token).
- A pass is a display copy. Losing a phone = rotate the QR code (existing function), which also refreshes the pass.
- Tests: pass building with a test certificate and JWT signing with a test key (generated in the test run, never committed); real device and issuer behaviour only on the client's accounts.
