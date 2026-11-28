---
version: 1
slug: "src-app-staff-page-tsx"
primary_target: "src/app/staff/page.tsx"
related_targets: []
---

# Staff dashboard (/staff)

Mode: Operate. Audience: counter staff on their own Android phone or iPhone, one hand, during service. Job: identify the customer (scan QR, typed/pasted code, or phone lookup), then award a stamp or hand out a reward, with no doubt about the outcome. Constraints: Romanian UI; database decides every rule; program in draft disables actions with the reason; minimum personal data (first name + initial, last 3 phone digits); provisional brand tokens only.

Chosen structure: "Cardul de ștampile" (dealt lead). Memorable moment: the stamp lands in the next empty circle of the customer's card.

Unresolved: official palette and fonts (client); camera behaviour on real devices not yet verified.

## Direction contract

THESIS: The customer is shown as the paper stamp card the shop would hand out, so staff read progress at a glance; it refuses the category default of a grey admin form with a balance number.
OWN-WORLD: White surface, ink #2d2d2d type and rules, orange #ff9400 owns every live state (primary action, filled stamp, available reward); the focus ring is ink, because orange on white is below 3:1; system UI stack; 12px/16px corners; circles for stamps, perforated-edge tickets for rewards; status colour only for errors and draft notices.
STORY: Staff open /staff, tap one big button to scan, see who the customer is and how far they are, tap once to stamp or confirm a reward, and see the result logged at once in today's activity.
FIRST VIEWPORT: Slim header (logo, employee name and role, logout). Program status line. Full-width orange "Scanează cardul" button (56px+) in the upper half, "Caută după telefon" and "Cod manual" as secondary buttons beneath, then "Activitate azi" list. After a scan the card replaces the start area: name + phone hint, large "5 / 8" count, stamp circles, reward tickets, primary "Acordă ștampila" fixed at the bottom in thumb reach.
FORM: Stamp-card structure, position 3 of 7 on the ranked list (dealt lead); seed:d46c07a30b1a6152. Signature move: the newly awarded stamp fills its circle with a short press animation (reduced-motion: instant).
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
