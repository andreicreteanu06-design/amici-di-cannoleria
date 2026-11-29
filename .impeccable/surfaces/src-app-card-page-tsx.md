---
version: 1
slug: "src-app-card-page-tsx"
primary_target: "src/app/card/page.tsx"
related_targets: ["src/app/inscriere/page.tsx","src/app/card/intrare/page.tsx","src/app/inscriere/gata/page.tsx","src/app/card/profil/page.tsx","src/components/customer-shell.tsx"]
---

# Customer card and customer flow

Scope: /card (primary), /inscriere, /card/intrare, /inscriere/gata, /card/profil, CustomerShell. Visitor mode: Operate (the customer checks progress and shows the QR at the counter, one-handed, on their own phone).

Audience: the ideal customer from the strategy, Sector 1 residents and office workers, 25+, above-average income, sociable, want a calm place with an Italian atmosphere. Copy speaks as the host who remembers you; plain Romanian, no exclamation points.

Constraint: the card works only at Cannoleria Titulescu; every customer page says so legibly. No program rule, reward or price is invented; numbers come from the owner's configuration.

Confirmed answers (2026-11-28): stamp progress leads the first screen; the card is a graphite object with orange stamps on a white page; a free display face with character for headings (Bricolage Grotesque, provisional until brand fonts arrive). The user did not pick on the decision page and said to continue, so the roll's lead structure (card stack) was built.

## Direction contract

THESIS: The customer's phone holds a small stack of Cannoleria cards, the way Wallet holds passes: the graphite stamp card in front, the QR card and the rewards card waiting below. It refuses the category default of one long white page of bordered panels with a progress bar.

OWN-WORLD: White page, ink #2d2d2d type, a graphite (ink) card with a held shadow, orange #ff9400 stamps with ink checks, dashed empty stamps at 25% white; white cards with hairline ink borders behind it; Bricolage Grotesque with optical sizing for greetings, counts and card titles, system UI for everything else; 24px card corners, 14px controls, 56px primary buttons in ink.

STORY: The customer opens the card, sees at once how many stamps they have and how far the next reward is, taps "Arată codul la casă" at the counter, and sees the exclusivity line that this belongs to Cannoleria Titulescu only.

FIRST VIEWPORT: Slim header (logo left, profile button right). "Ciao, Maria" in display type. The graphite stamp card at full column width: card name and location top row, the count at 4.5rem with "din N ștampile", the stamp grid in balanced rows, one line on the next reward. Directly below, the collapsed headers of the QR card and the rewards card, each a full-width tappable strip; the QR strip sits in thumb reach.

FORM: Card stack, position 4 on my ordered list (wallet stack, sheet QR, two-sided card, progress dial, reward path, tab bar, single card). Signature interaction: tapping a collapsed card raises it to the front with a view transition (drawer curve, interruptible by the browser, instant under reduced motion). seed: f54f5de26e0bbbb1

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
