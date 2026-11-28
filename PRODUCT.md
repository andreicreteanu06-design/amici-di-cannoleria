# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Customers** of Cannoleria Titulescu (Bucharest) who join the loyalty program on their own phone, in the shop or from a link, and show a QR card at the counter.
- **Staff** working the counter during service, on their own Android phone or iPhone (no shared tablet). They scan the customer's QR or look the customer up by phone number, award stamps and hand out rewards, often with a queue waiting and one hand busy.
- **The owner** (role `admin`), who configures and approves the program rules and reviews operations (owner dashboard: later phase).

## Product Purpose

A digital loyalty card for one shop: stamps for visits, rewards when the balance reaches what the owner configured. It replaces a paper card, keeps an auditable ledger and stays usable on any phone browser. Success for staff: a correct stamp or redemption in a few seconds, with no doubt about what happened.

## Positioning

A single-location pilot built for Cannoleria Titulescu, not a multi-tenant SaaS. Every commercial rule comes from the owner's configuration; nothing is assumed.

## Operating Context

- Counter service, busy moments, bright or uneven light, phone held in one hand; the customer shows their card on their own phone.
- Interface language: Romanian. Customer-facing legal texts are placeholders until approved.
- The program stays in **draft** until the owner configures and approves its rules; until then stamps and rewards cannot be given.

## Capabilities and Constraints

- Next.js App Router, TypeScript strict, Tailwind CSS 4, Supabase (PostgreSQL, Auth, RLS), Zod. Hosting on Vercel (EU).
- Balances are never stored; they are the sum of an append-only ledger. All writes go through database functions that check the employee, lock the card and take an idempotency key.
- Staff identify a customer by scanning the card QR (a random 64-hex token, no personal data), by typing or pasting that code, or by phone number. By owner decision, staff may also award a stamp after a phone lookup, without the QR; those stamps are marked as such. Rewards need the QR.
- Staff see all operations at the location; only the owner reverses operations.
- Not configured yet: a real Supabase project, SMS provider, CAPTCHA. Do not present live integration as working.

## Brand Commitments

- Name: Cannoleria / Amici di Cannoleria; logo `public/brand/logo-cannoleria.png` ("La tradizione continua").
- Colors are **provisional**, taken from the public website: ink `#2d2d2d`, white surface, accent orange `#ff9400`. Official palette, fonts and an SVG logo are still missing; do not invent new brand colors or logos.

## Evidence on Hand

- No testimonials, customer numbers, prices or program rules exist yet; do not fabricate any.

## Product Principles

1. Correctness before speed: an operation is either clearly done or clearly not done.
2. The database is the authority; the browser is never trusted for identity, rules or balances.
3. Show the minimum personal data needed for the task.
4. No invented commercial rules: missing configuration disables the action and says why.

## Accessibility & Inclusion

Large touch targets and readable text for use in a hurry, one-handed, in variable light; WCAG AA contrast.
