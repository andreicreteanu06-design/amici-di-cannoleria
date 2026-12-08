---
name: Amici di Cannoleria
description: Digital loyalty card for Cannoleria Titulescu; a stack of shop cards on the customer's phone, and a paper stamp card for counter staff.
colors:
  ink: "#2d2d2d"
  surface: "#ffffff"
  accent: "#ff9400"
  accent-hover: "#ffa21f"
  error-wash: "oklch(97.1% 0.013 17.38)"
  error-ink: "oklch(39.6% 0.141 25.723)"
  error-line: "oklch(50.5% 0.213 27.518)"
typography:
  display:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  headline:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  title:
    fontFamily: "system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.43
  card-count:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "4.5rem"
    fontWeight: 700
    lineHeight: 0.85
    letterSpacing: "-0.045em"
    fontFeature: "tnum"
  greeting:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.03em"
  page-title:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  card-name:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  card-heading:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  section-title:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.01em"
  strip-title:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  lead:
    fontFamily: "system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.625
  figure:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  confirm-title:
    fontFamily: "Bricolage Grotesque, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "-0.01em"
  label-small:
    fontFamily: "system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.33
rounded:
  md: "6px"
  lg: "8px"
  xl: "12px"
  control: "14px"
  2xl: "16px"
  strip: "24px"
  card: "28px"
  full: "9999px"
spacing:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.xl}"
    padding: "0 20px"
    height: "56px"
    width: "100%"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.ink}"
  button-primary-hero:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    height: "80px"
    width: "100%"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "0 16px"
    height: "48px"
    width: "100%"
  button-customer:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "56px"
    width: "100%"
  button-customer-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "48px"
    width: "100%"
  input-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "0 16px"
    height: "48px"
  input-customer:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.lead}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "52px"
  chip-scanned:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "4px 12px"
  chip-ink:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "4px 12px"
  exclusivity-pill:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "6px 12px"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.2xl}"
    padding: "20px"
  step-disc:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    size: "36px"
  copy-button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  stamp:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    size: "52px"
  stack-card-graphite:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "24px"
  stack-card-light:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "24px"
  stack-strip:
    rounded: "{rounded.strip}"
    padding: "36px 20px 16px"
    height: "84px"
  reward-ready-band:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.2xl}"
    padding: "14px 16px"
  group-list:
    rounded: "{rounded.2xl}"
    padding: "14px 16px"
  button-owner-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    padding: "0 20px"
    height: "48px"
  button-owner-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.ink}"
  button-owner-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "0 16px"
    height: "44px"
  button-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.error-ink}"
    rounded: "{rounded.xl}"
    padding: "0 16px"
    height: "44px"
  button-danger-hover:
    backgroundColor: "{colors.error-wash}"
    textColor: "{colors.error-ink}"
  segment-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.xl}"
    padding: "0 16px"
    height: "44px"
  input-owner:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    padding: "0 16px"
    height: "48px"
  owner-rail:
    backgroundColor: "{colors.surface}"
    padding: "24px 16px"
    width: "256px"
  owner-rail-item:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    padding: "0 12px"
    height: "44px"
  lifecycle-card:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "32px"
  chip-status-active:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "4px 12px"
  unset-marker:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "2px 8px"
  figure-cell:
    textColor: "{colors.ink}"
    typography: "{typography.figure}"
    rounded: "{rounded.2xl}"
    padding: "20px"
  owner-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.2xl}"
    padding: "24px"
  confirm-panel:
    backgroundColor: "{colors.surface}"
    typography: "{typography.confirm-title}"
    rounded: "{rounded.2xl}"
    padding: "20px"
---

# Design System: Amici di Cannoleria

<!-- PROVISIONAL: palette and fonts are not official. The palette comes from the public Cannoleria website (computed styles, Nov 2026); the display face (Bricolage Grotesque) and the system UI body stack are placeholders. The favicon (src/app/icon.png, 96x96) and the PWA icons (public/icons/*) are provisional too: generated from the raster logo on a white square (see public/icons/README.md); the manifest's theme and background colours are white. The official palette, fonts, an SVG logo and a square mark are still owed by the client. When they arrive, replace the four brand custom properties (ink, surface, accent, accent-hover) and the --font-display theme token in src/app/globals.css (and the next/font import in src/app/layout.tsx), then re-run /impeccable document. -->

## Overview

**Creative North Star: "The Counter Stamp Card"**

The interface is the shop's loyalty card, rebuilt for a phone held in one hand. On the staff side it is the paper stamp card handed across the counter. On the customer side it is a small stack of Cannoleria cards in the customer's pocket, the way a wallet app holds passes: the graphite stamp card in front, the QR card and the rewards card tucked below as strips. A white page with ink type and translucent ink tints carries everything. Orange is the shop's one voice, and it marks what is live: the main staff action, a filled stamp, a reward you can take now, the current navigation item.

The owner dashboard is the same card, seen from the back office. Its home is the program's own lifecycle on the graphite card (Ciornă, Reguli, Recompense, Aprobare, Activ), with the steps filling orange as the owner completes them and one action for the next step. Below it sit quiet figure cells that say what they count, white panels, and ink-only charts. Every change to live rules passes through an explicit confirmation panel.

Density is low and touch targets are large: one narrow column (36rem for staff, 28rem for customers), primary buttons 56 to 80px tall, the staff stamp action pinned at the bottom in thumb reach. The owner dashboard is the one denser surface: a 256px rail and a 64rem main column with two-column panel grids on wide screens, 48px primary and 44px secondary controls. The UI is in Romanian throughout, sentence case, and copy states outcomes plainly. Depth is flat except for the card in front: one lifted card per screen.

All brand values are provisional. Swapping the four brand custom properties (ink, surface, accent, accent-hover) re-skins every surface; swapping `--font-display` re-sets every display heading.

**Key Characteristics:**
- White page, ink `#2d2d2d` text, every grey made from a translucent ink tint, orange `#ff9400` as fill only.
- Bricolage Grotesque with optical sizing for greetings, counts, names and card titles on every surface; system UI for everything else. Tabular figures for counts, times and identifiers.
- Corners step by role: 12px staff controls, 14px customer controls, 16px panels and grouped lists, 24px stack strips, 28px the card in front. Full circles for stamps and pills.
- Signature objects: the stamp grid with dashed empty circles, perforated reward tickets with notched stubs, the customer card stack, and the owner's program lifecycle card.
- Owner numbers never stand alone: every figure names its period and carries a one-line definition; an undecided rule reads "Neconfigurat".
- Two motion moments: a new stamp presses onto the staff card, and a tapped strip rises to the front of the customer stack.
- The card belongs to Cannoleria Titulescu only, and every customer page says so.

## Colors

The palette is one warm orange accent on white and near-black, with every intermediate grey made as a translucent ink tint rather than a separate grey token.

### Primary
- **Cannoleria Orange** (accent): fills the staff and owner primary action, filled stamps, the reward-ready band on the customer card, the done steps of the owner lifecycle progress (with a small orange check beside a done step's label on graphite), the "Activ" status chip, the active navigation underline (staff tabs, owner tabs, owner rail label), the scanner corner brackets, the numbered step discs on the landing page, and link underlines (as a 2px decoration, never the text). As a wash, 15% marks success and info notices, 20% the "Card scanat" chip and an available reward stub on staff, 25% an available reward stub on the customer card. 35% orange mixed with white is the text-selection colour, and orange is the default browser `accent-color`.
- **Orange Lift** (accent-hover): a real token (`--brand-accent-hover`, exposed to Tailwind as `accent-hover`) for the hover state of the orange primary button on staff and owner, and nothing else. It swaps with the palette like the other brand properties.

### Neutral
- **Counter Ink** (ink): all text, the focus ring, the caret, the customer primary button fill, the graphite stamp card and welcome card, the dark chips ("Găsit după telefon", "Fără QR"), customer checkboxes (`accent-color` ink), the scanner backdrop. Lower-emphasis roles use ink at reduced opacity, never a new grey: 72 to 75% for secondary text and for field placeholders (staff, customer and owner), 40 to 45% for separator dots, 35% for a hovered field stroke, 20 to 30% for field strokes, secondary-button borders, dashed strip-icon tiles and the ticket perforation, 12 to 15% for card and ticket hairlines (12% customer, 15% staff), 8 to 10% for dividers, 4 to 6% for grouped lists, the profile avatar, the exclusivity pill and hover washes. On the owner dashboard: ink fills the selected range preset, every chart bar and the "Dezactivat" badge; 2px solid ink borders the confirmation panel; 12% is the panel and bordered-list hairline, 8% their row dividers; 6% the current rail item, the "Neconfigurat" marker and the loading skeleton; 4% the figure cells, empty-state blocks and the rail hover.
- **Paper White** (surface): the page and every light card, panel and field background, the text on ink, and the install manifest's theme and background colour. On the graphite card, surface tints do the grey work: 72 to 85% for secondary text, 25% dashed for empty stamps, 12% for the inner rule and the paused pill, 10 to 15% for the "Ciornă" and "În pauză" status chips, 10% for the strip icon tile. On the lifecycle progress the next step's bar is 45% white and later steps 15%; a secondary action on graphite has a 30% white border and a 10% white hover.

### Status
- **Error Wash / Error Ink** (error-wash, error-ink): error notices on both sides (staff errors, camera failures, a customer form or save failure), as a wash panel with dark red text.
- **Error Line** (error-line): field errors and invalid field strokes on every surface, and the temporary placeholder note on the legal pages (2px dashed border; it marks unwritten legal text and is not a pattern for new surfaces). At 40% it borders the owner danger button, whose label is Error Ink and whose hover is Error Wash.

### Named Rules
**The Orange Is a Fill Rule.** Orange never carries text on white; it is below 3:1 contrast there. It fills a shape and the text on it is ink, as on stamps and the reward-ready band. Where orange marks text (links, the active tab, the current rail item), it does so as an underline or border beneath ink text. On the owner dashboard orange fills the done steps of the lifecycle progress and the "Activ" chip, and nothing in a chart: bars, the maximum line and the peak are never orange.

**The Ink Tint Rule.** Greys are ink at an opacity on white, and white at an opacity on graphite. Do not add grey hex values; they would not follow a palette swap.

**The Legible Secondary Rule.** Secondary text never drops below 72% ink on white or tinted surfaces (72% white on graphite), so it holds AA. Lighter tints are for strokes, placeholders and separators, not for words someone must read.

**The Status Is Only for Trouble Rule.** Red appears only for errors and for the owner danger button on actions that stop or undo something live: pausing the program, sending it back to draft, deactivating a reward or an employee account, blocking a customer. Success and info use the orange wash; drafts, disabled states and neutral notices use the ink wash.

## Typography

**Display Font:** Bricolage Grotesque, loaded with its `opsz` axis and `latin-ext` (for ș, ț), via the `--font-display` token (with system-ui, sans-serif)
**Body Font:** system-ui (with Segoe UI, Roboto, Arial, sans-serif)
**Label/Mono Font:** the platform monospace, only for card codes and QR tokens

**Character:** A grotesque with a bit of hand in it sets the shop's voice on the customer cards, against a quiet native stack for reading and operating. Optical sizing is automatic: the 4.5rem count gets the tight display cut, the 1.0625rem strip titles the open text cut. Both faces are provisional placeholders until the client supplies brand fonts. All three surfaces use the display face for voice: customer greetings and cards, the owner's titles and figures, and on staff the customer's name, the balance and the rewards title.

### Hierarchy
Customer (display face unless noted):
- **Card count** (700, 4.5rem, line-height 0.85, -0.045em, tabular): the stamp balance on the graphite card, beside "din N ștampile" in 1.0625rem secondary white.
- **Greeting** (700, 2.125rem, line-height 1, -0.03em): "Ciao, Maria" above the stack.
- **Page title** (700, 2rem, 1.08, -0.025em, balanced wrap): landing, sign-up, sign-in, welcome, profile, suspended-card and legal headings, and the staff sign-in and password pages.
- **Card name** (600, 1.75rem, tight, -0.02em): the member name on the welcome card, the draft line on the stamp card.
- **SMS step heading** (600, 1.5rem, tight, -0.015em).
- **Card heading** (600, 1.375rem, tight, -0.015em): "Arată codul la casă" and "Recompense" on an open card.
- **Section title** (600, 1.25rem, -0.01em): "Vizitele tale", profile sections.
- **Strip title** (600, 1.1875rem from 360px, 1.0625rem below, -0.01em): the title on a tucked strip.
- **Lead** (system, 400, 1.0625rem, relaxed, 75% ink): the paragraph under a page title. Customer buttons and fields also set 1.0625rem.

Staff:
- **Display** (display face, 700, 3rem, line-height 1, -0.03em, tabular): the stamp balance on the staff card, beside "din 8 ștampile" at 1.125rem.
- **Headline** (display face, 600, 1.5rem, tight, -0.015em): the customer's name on the staff card.
- **Rewards title** (display face, the confirm-title values: 600, 1.125rem, -0.01em): "Recompense" above the reward tickets on a scanned card.
- **Title** (system, 600, 1.125rem): the primary button label and the activity heading; the hero scan button goes to 1.25rem.

Owner (display face unless noted):
- **Page title** (the customer page-title size): every owner page heading, with a 72% ink lead below in body size.
- **Lifecycle name** (700, 1.75rem, tight, -0.02em): the program name on the lifecycle card.
- **Figure** (700, 2.25rem, line-height 1, -0.03em, tabular): the number in a figure cell. The customer card hero on the owner customer page sets its balance at 3.5rem, 700, -0.04em.
- **Section title** (600, 1.25rem): panel titles.
- **Confirm title** (600, 1.125rem, -0.01em): the question at the top of a confirmation panel (including block, unblock and new-QR on the customer page) and the title of an inline add or edit form.
- **Delta** (600, 1.125rem, tabular): the signed stamp change at the end of a history row.

Shared:
- **Body** (400, 1rem, 1.5): running text, notices, list rows. Staff text fields set 1.125rem.
- **Label** (500, 0.875rem): chips, pills, navigation, metadata, helper text, strip hints, the exclusivity footer. Small staff and owner badges, figure definitions and chart axis labels drop to 0.75rem (label-small).

### Named Rules
**The Display Is for Voice Rule.** The display face sets greetings, counts, figures, card, page, panel and confirmation titles, and the avatar initial. Labels, body, buttons and fields stay in the system stack.

**The Tabular Figures Rule.** Every count, time, phone number and card number uses tabular figures so values do not jitter when they change.

**The No Small Caps Rule.** Headings are sentence case in Romanian; there are no uppercase labels or tracked-out kickers above headings.

## Layout

Staff, customer and login pages are one centred column on every viewport: staff 36rem, customer 28rem, login 24rem (the staff sign-in and password pages share one frame: the 152px logo centred, then the page title and lead, then the form, 24px apart, centred vertically with 20px side padding). Wider screens add white space, not columns. Staff pages pad 16px at the sides with a 16px block gap and 20px card padding. Customer pages pad 20px at the sides with a 28px block gap and 24px card padding; the header and footer respect the safe-area insets.

Customer pages share one shell: a slim header (logo left, 136px, 152px from 360px; a 44px avatar circle or a "Cardul meu" back link right), the column, and the exclusivity footer behind a 10% ink hairline. The landing page, the suspended-card page and the legal pages use the same shell: the landing page stacks the title, lead and exclusivity pill, then the three numbered steps as an inset grouped list, then the ink primary "Înscrie-te" with the "Intră în cont" quiet link under it; it does not link to staff or owner pages. The first viewport of the card page holds the greeting, the front card at full column width and the tops of the strips below it, so the QR strip sits in thumb reach.

The stamp grid lays out at most five circles per row in balanced rows (8 = 4 + 4): 52px max with a 10px gap on staff, 56px max with a 12px gap and spread to the card edges on the customer card. On the staff card the main action lives in a sticky bottom bar (95% white, light backdrop blur, hairline top rule) that respects the safe-area inset; from 640px up it stops bleeding to the edges and the grid centres. Short viewports (600px tall or less) tighten staff header, card padding and gaps.

The owner dashboard is the exception. From 1024px a sticky, full-height 256px rail sits at the left behind a 10% ink hairline (24px by 16px padding, logo 150px, 32px gap to the sections, the account pinned at the bottom). The main column is 64rem at most, padded 16px at the sides (24px from 640px, 40px from 1024px), 24px at the top (40px from 1024px), with a 24px gap between blocks. Below 1024px the rail becomes a header: logo (128px) and account on one row, then the section tabs. Figure cells lay out one per row, two from 480px and four from 1280px, with a 12px gap. Paired panels sit side by side from 1024px or 1280px (overview: chart beside recent activity; program: rules beside approval; customer: card and contact beside history). Program rule fields go two per row from 768px.

## Elevation & Depth

Flat by default. Surfaces separate by ink hairlines and tonal washes. The card in front is the one lifted object on any screen: the staff stamp card, the front card of the customer stack, the welcome card, the owner lifecycle card, the customer card hero on the owner customer page. Tucked strips in the stack carry only a short contact shadow so they read as cards behind, not as floating panels. The staff action bar separates by translucency and blur.

### Shadow Vocabulary
- **Held card** (`box-shadow: 0 6px 20px -12px rgb(45 45 45 / 0.35)`): the staff stamp card.
- **Front graphite** (`box-shadow: 0 24px 44px -24px rgb(45 45 45 / 0.7), 0 2px 6px rgb(45 45 45 / 0.18)`): the graphite stamp card in front of the stack, the welcome card, the owner lifecycle card and the owner customer card hero.
- **Front light** (`box-shadow: 0 24px 44px -28px rgb(45 45 45 / 0.45), 0 1px 3px rgb(45 45 45 / 0.08)`): a white card (QR, rewards) when it is in front.
- **Tucked strip** (`box-shadow: 0 8px 18px -14px rgb(45 45 45 / 0.5)`): each strip behind the front card.

### Named Rules
**The One Lifted Card Rule.** One card is lifted per screen: whichever card is in front of the customer stack, the staff stamp card, the welcome card, the owner lifecycle card (overview and program pages), or the customer card hero on the owner customer page. Strips behind get the tucked-strip contact shadow only. Lists, panels, figure cells, confirmation panels, tickets, notices and buttons stay flat.

## Shapes

Soft corners with a clear step by role: 6px for the QR thumbnail and the "Neconfigurat" marker; 8px for staff quiet controls, back links and the header logo link; 12px for staff and owner controls, fields and notices, rail items, reward tickets, the empty chart block, the QR image and the code box; 14px for customer buttons and fields (including the staff sign-in and password fields, which use the customer field) and the copy button; 16px for staff cards and panels, owner panels, figure cells, bordered lists and confirmation panels, customer grouped lists, notices and the reward-ready band; 24px for stack strips; 28px for the card in front, the welcome card (credit-card proportion, 1.586:1), the owner lifecycle card and the owner customer card hero. Circles are for stamps, the landing step discs, chips, pills, the avatar and progress bars, including the five 6px lifecycle bars.

Three shapes are particular to this system. Stamps are circles: dashed (2px, 25% ink on white or 25% white on graphite) when empty, solid orange with an ink check when stamped. Reward tickets are bordered strips with a 56px stub, a dashed 30% ink perforation, and semicircular notches (about 7px) masked out of the top and bottom at the perforation. The card stack overlaps each strip 24px under the card above and insets it 6px per side for each step of depth, so the stack narrows as it goes back.

## Components

### Buttons
Large, full-width and tactile. Each one compresses slightly when pressed.
- **Primary (staff):** orange fill, ink 600-weight label, 12px corners, 56px minimum, line icon at left, Orange Lift on hover. The hero "Scanează cardul" variant is 80px tall with a 1.25rem label and a 28px icon.
- **Primary (owner):** orange fill, ink 600-weight 1rem label, 12px corners, 48px minimum, 20px side padding, Orange Lift on hover. Disabled goes to an ink 10% fill with 50% ink text. One primary per block: the lifecycle card's next step, a form's save, a confirmation's commit.
- **Primary (customer):** ink fill, white 600-weight 1.0625rem label, 14px corners, 56px minimum, 20px side padding. Disabled drops to 50% opacity. The staff sign-in and password pages use it too.
- **Secondary:** white with a 20% ink border, 500 weight; 48px tall with 12px corners on staff (ink 5% wash on hover), 44px on owner, 14px corners on customer. On the graphite lifecycle card it turns transparent with a 30% white border and white text.
- **Danger (owner):** white, 1px Error Line border at 40%, Error Ink 500-weight label, Error Wash hover, 44px, 12px corners. Used only to pause the program, send it back to draft, deactivate a reward or an employee account, or block a customer. It commits inside a confirmation panel; the button that opens the panel is secondary, except "Blochează clientul", which opens its panel as a danger button too.
- **Range presets (owner analytics):** a row of 44px segments with 12px corners: the selected preset is an ink fill with a white 500-weight label, the others are secondary buttons.
- **Quiet:** text with a 2px orange underline offset 4px, 44px tall ("Înapoi", "Retrimite codul", "Schimbă numărul"). On the customer profile, "Ieși din cont" is a 44px pill in 75% ink with an ink 5% hover wash.
- **Copy button:** a 44px secondary with 14px corners, 1px 20% ink border, 500 weight, ink 5% hover; its label turns into the outcome ("Copiat", or a fallback that says to read the code) in a polite live region.
- **Icon button:** 44px, 12px corners on staff; the customer avatar is a 44px circle on a 6% ink tint holding the initial in the display face.
- **Hover / Focus / Active:** 150ms ease-out on transform and background. Press scales to 0.98 (0.95 icon buttons and avatar, 0.985 stack strips). Focus is the global 2px ink outline offset 2px. Disabled staff primary goes to an ink 10% fill with 50% ink text.

### Chips and Pills
- **Staff chips:** pill, 0.875rem/500, 4px by 12px. Orange wash (20%) for a scanned card, ink fill for exceptional provenance (found by phone, stamped without QR), ink 10% for a reversed operation.
- **Exclusivity pill:** 6% ink pill, 0.875rem/500, with a 16px location-pin icon: "Valabil doar la Cannoleria Titulescu". It sits under the lead on sign-up and inside the open QR card.
- **Paused pill:** 12% white on the graphite card, "În pauză".
- **Owner status chip:** a pill on the lifecycle card, 0.875rem/600, 4px by 12px. "Activ" is an orange fill with ink text; "Ciornă" is 10% white with 85% white text; "În pauză" is 15% white with white text; with no program yet it reads "Neconfigurat" in the draft style.
- **"Neconfigurat" marker:** 6px corners, ink 6% tint, 0.875rem/500 at 72% ink, 2px by 8px. It stands in for every rule or count the owner has not decided, in the rule summary and beside an empty rule field's hint.
- **Small badges (owner):** 0.75rem/500 pills, 2px by 8px: ink 10% for a past or inactive state ("Anulată", "Inactivă", "Blocat"), ink 6% for the role ("Proprietar", "Personal"), ink fill with white text for a disabled account ("Dezactivat").

### Cards / Containers
- **Staff stamp card:** 16px corners, white, 15% ink hairline, 20px padding (16px on short viewports), held-card shadow.
- **Grouped list (customer):** an inset grouped list as in a phone's settings: one 4% ink block with 16px corners, rows 14px by 16px divided by 8% ink hairlines. Used for visit history, profile data and the consent record.
- **Notices:** staff notices are 12px-corner panels with 16px padding and a leading icon; customer notices, and the error and status blocks on the staff sign-in and password pages, are 16px-corner panels with 16px padding. Success and info use a 15% orange wash, errors use Error Wash with Error Ink, neutral and draft notices a 5% ink wash. Owner notices follow the staff form (12px corners, leading icon).
- **Owner panel:** white, 12% ink hairline, 16px corners, 20px padding (24px from 640px), 16px internal gap; title in the section-title size with an optional 0.875rem 72% aside (a count, a date, or a quiet link) on the same baseline.
- **Figure cell:** ink 4% tint, no border, 16px corners, 20px padding. A 0.875rem/500 72% label that carries its period ("Ștampile · 30 de zile"), the figure, an optional 0.875rem ink detail line ("612 de la început"), then a one-line 0.75rem definition at 72% ink saying exactly what is counted.
- **Bordered list (owner):** 12% ink hairline, 16px corners, 8% ink dividers, rows 12 to 14px by 16px; a linked row takes an ink 3% hover wash. Customers, employees, card history and the reward log use it.
- **Empty block:** an ink 4% block with 16px corners, 24px padding and centred 72% ink text that says what will appear here and why it is empty.
- **Confirmation panel:** shared by staff and owner. A 2px solid ink border, 16px corners, 20px padding. On the owner side it opens with the question in the confirm-title size, then (for approval) the rule summary as an inset grouped list (ink 4%, 8% dividers, label at 72% left, value in 500 weight right, "Neconfigurat" where unset), the consequence in 72% ink, and a secondary "Renunță" before the primary or danger commit. Inline add and edit forms for rewards and employees use the same frame. On staff it holds a Renunță / Confirmă pair.

### Inputs / Fields
- **Staff:** white, 1px 25% ink stroke, 12px corners, 48px minimum, 1.125rem text, 72% ink placeholder, labels above in 500 weight. Code entry uses the monospace face.
- **Customer:** one shared field: white, 1px 20% ink stroke (35% on hover), 14px corners, 52px minimum, 1.0625rem text, 72% ink placeholder. The customer phone form and the staff sign-in and password pages all use it. Label above in 500 weight, helper text under the label in 0.875rem at 72% ink. Checkboxes are 22px with ink `accent-color`.
- **Owner:** the staff field at 1rem with tabular figures: white, 1px 25% ink stroke, 12px corners, 48px minimum, 72% ink placeholder, label above in 500 weight, a unit suffix ("ștampile", "lei", "zile") inside the right edge at 72% ink, and the hint below in 0.875rem at 72%.
- **Select and date:** native controls in the palette. A select drops the platform arrow for an ink 2px-stroke chevron, 1.125rem, 14px from the right edge, with 40px right padding. The date picker's calendar icon sits at 72% opacity.
- **Focus:** the global 2px ink outline.
- **Error:** stroke and 0.875rem message in Error Line, on every surface.

### Navigation
- **Staff:** a tab row under the header, 0.875rem/500, 44px tall. The current tab has a 3px orange bottom border under ink text; inactive tabs are secondary ink and go to full ink on hover. The header holds the logo, the employee name in 600 weight, the role, and a logout icon button, closed off by a 10% ink hairline.
- **Owner rail (from 1024px):** the logo, then the six sections as 44px rows: a 20px line icon and a 1rem/500 label, 12px gap, 12px corners. Inactive rows are 72% ink, going to full ink on an ink 4% hover wash; the current row is full ink on an ink 6% tint, with a 3px orange underline offset 7px under the label only. A 1px 10% ink divider separates the sections from the "Ghișeu" link (counter icon) back to staff. The account sits at the bottom: name in 600, "Proprietar" at 72%, a 44px logout icon button.
- **Owner tabs (below 1024px):** the staff tab row under the owner header, horizontally scrollable with the scrollbar hidden, 20px gap, ending in "Ghișeu". The current tab carries the 3px orange bottom border and is scrolled into view (centred) on every navigation; the row fades out over its last 15% at the right edge so a cut-off tab reads as more to scroll.
- **Customer:** no tab bar. The header carries the logo (home link) and either the avatar (to the profile) or a "Cardul meu" back link with a chevron. Cross-links between sign-up and sign-in are centred quiet links.

### Card Stack (signature, customer)
The customer's cards as a wallet stack. The front card is open at full width with 28px corners: graphite for the stamp card, white with a 12% ink hairline for the QR and rewards cards, lifted with the matching front shadow. The other cards sit below as strips: 24px corners, at least 84px tall, tucked 24px under the card above, inset 6px per side per step of depth, tucked-strip shadow. A strip shows a 44px icon tile, the strip title and a 0.875rem hint at 72%. The QR strip's tile holds a real 40px QR thumbnail of the customer's own code; the rewards strip's tile is a dashed 25% ink stub holding the next reward's stamp count in the display face; on graphite the tile is a 10% white square.

Tapping a strip raises its card to the front with a view transition: 420ms on `cubic-bezier(0.32, 0.72, 0, 1)`, focus moving to the raised card. Under reduced motion, or without view-transition support, the swap is instant.

### Stamp Card (signature)
On staff: the customer's name (headline), masked phone and card number, a provenance chip top-right, the display count, then the stamp grid. A newly awarded stamp plays `stamp-press`: it scales down from 1.45 at -12deg, overshoots to 0.94 at 2deg, and settles, over 320ms on `cubic-bezier(0.16, 1, 0.3, 1)`. It is instant under reduced motion, and the phone vibrates 60ms.

On the customer card it is the graphite card in front: "Amici di Cannoleria" and "Cannoleria Titulescu" across the top, the 4.5rem count, the stamp grid, then one line about the next reward behind a 12% white rule.

### Reward-Ready Band
When a reward can be taken now, the next-reward line on the graphite card becomes an orange band with ink text, 16px corners, 14px by 16px padding, bleeding 8px past the card's content edge: "{reward} te așteaptă. Cere recompensa la casă."

### Reward Ticket (signature)
A notched, perforated strip. The stub shows the required stamp count in bold tabular figures (display face on the customer card): orange wash when the reward is available, ink 4 to 5% wash with muted text when it is not. The body shows the name, an optional description and a cost or availability line. On a scanned staff card, a secondary "Folosește" button sits at the right.

### Welcome Card
A graphite card at credit-card proportion (1.586:1), 28px corners, 24px padding, front-graphite shadow: "Amici di Cannoleria" and the location across the top, "Membru" and the member's full name in the card-name size at the bottom. It is decorative and hidden from assistive tech; the heading above it carries the message.

### Exclusivity Line
Every customer page ends with a footer behind a 10% ink hairline: a location-pin icon, "Doar la Cannoleria Titulescu." in 600-weight ink, then the rest of the sentence at secondary weight, in 0.875rem. The pill form repeats it on sign-up and on the QR card.

### Activity List (staff)
Grouped by day ("Azi", "Ieri", date) under 0.875rem/600 headings. Each group is a 16px-corner bordered list with 10% ink dividers. A row has the time in tabular figures, then customer and operation in 500 weight with the employee below, then trailing chips. A reversed row is struck through at 40% ink.

### Program Lifecycle Card (signature, owner)
The owner's home and the head of the program page: a graphite card, 28px corners, 24px padding (32px from 640px), front-graphite shadow. The top row holds the program name in the lifecycle-name size and the status chip at the right. Below it, five progress bars (6px tall, full circles, 8px gap) for Ciornă, Reguli, Recompense, Aprobare and Activ: done steps fill orange, the next step is 45% white, later steps 15% white. From 640px each bar has its label under it in 0.875rem (white with a 14px orange check when done, 72% white when not); on phones the labels are visually hidden and one 85% white line above the bars reads "Pasul N din 5: {pas}". A 12% white rule closes the card's body, then one sentence in 85% white says what is missing or what the current state means, beside at most one action: an orange primary for the next step while in draft, a secondary-on-graphite "Vezi regulile" once approved. Each step's done or missing state is spoken to screen readers.

### Bar Chart (owner)
Daily bars for one series in SVG, no chart library. Bars are ink with barely rounded tops, on a 15% ink baseline, under a dashed 12% ink line at the maximum labelled at the right with its value in 0.75rem 72% tabular figures. Only the first and last dates label the axis. The caption gives the series in 600 weight and, in 0.875rem at 72%, the total for the interval, adding the peak day only when one day is the unique maximum. With no records the chart is replaced by a 128px empty block ("Nicio înregistrare în acest interval."). A visually hidden table carries every day and value. No orange, no highlighted bar, no gridlines beyond the two lines.

### Loading Skeleton (owner)
Page-shaped: a 36px title block, the 28px-corner lifecycle block (on the overview and program pages only), then four figure-cell blocks in the figure grid. Blocks are ink 6% with 16px corners and pulse; the pulse stops under reduced motion. The skeleton is one status region labelled "Se încarcă".

### Landing Steps (customer)
"Cum funcționează" as an inset grouped list: three rows, 16px padding, 16px gap, 8% ink dividers. Each row leads with a 36px orange disc holding the step number in the display face, 700, ink, then the step title in 600 weight and one line of 72% ink text below.

### Customer Code Change
Inside the open QR card, below the exclusivity pill, two disclosures with quiet-link summaries and a chevron that turns 180deg in 200ms: "Codul nu se scanează?" (the grouped code on a 5% ink box with 12px corners in the monospace face, plus the copy button) and "Codul a ajuns la altcineva?". The second holds a two-step change: a 72% ink explanation, then the quiet "Schimbă codul"; tapping it swaps in the ink primary "Da, schimbă codul" above a quiet "Renunță". The outcome shows in an orange-wash or Error Wash notice and the page reloads the new code.

### Account and Code Panel (owner)
"Cont și cod" on the owner customer page is an owner panel. A blocked customer shows an Error Wash line at the top. The actions are a row of secondaries ("Schimbă codul QR", "Deblochează") and the danger "Blochează clientul". Each opens a confirmation panel (2px ink border, confirm-title question, 72% consequence); blocking requires a reason (at least 3 characters, an owner field labelled as visible only to the owner) before its danger commit is enabled. Unblock and new code commit with the orange primary. The account history below is an inset grouped list: action in 500 weight, then date, author and reason in 0.875rem 72% tabular figures.

### Suspended Card (customer)
A blocked customer lands on a page with the page title, one lead that says stamps are kept and to speak to staff, and the 44px "Ieși din cont" pill. It names no reason.

### Legal Pages (customer)
Terms and privacy use the customer shell: page title, then the version line in 0.875rem 72% ink tucked under it. The body is currently a placeholder note (2px dashed Error Line, 16px corners, 20px padding); it marks text still owed by the owner and is content, not design.

### Icons
Inline SVG line icons on a 24px grid, round caps and joins, in currentColor: 1.75 stroke at 20 to 22px by default (20px in the owner rail), 1.9 to 2 for 16 to 18px chevrons and pins, 2.75 for the check inside a stamp. The favicon (96x96) and the PWA icons (192, 512, a maskable 512 and a 180 apple-touch icon) are provisional rasters of the logo on white, to be replaced by the client's square mark under the same file names.

### Named Rules
**The Defined Figure Rule.** No owner number appears alone: its label names the period, and a one-line definition says what is counted and what is left out.

**The Undecided Is Shown Rule.** Where the owner has not set a rule, the interface says "Neconfigurat"; it never fills in a suggested value.

**The Confirm Before Live Rule.** Approving, pausing, resuming, returning to draft, deactivating, blocking or unblocking a customer and replacing a QR code each open a confirmation first; nothing that changes what staff or customers see happens on one click.

## Do's and Don'ts

### Do:
- **Do** put ink text on orange fills, and use orange as fill, border or 2px underline only.
- **Do** make every grey from ink at an opacity (white at an opacity on graphite), so a palette swap carries through.
- **Do** keep secondary text at 72% ink or stronger.
- **Do** keep touch targets at least 44px and staff and customer primary actions at least 56px, with the staff main action pinned in thumb reach. Owner primaries are 48px and owner secondaries 44px.
- **Do** use the global ink focus ring (2px, offset 2px) on every interactive element.
- **Do** use tabular figures for counts, times and identifiers.
- **Do** set greetings, counts and card titles in the display face through `--font-display`, and leave optical sizing on.
- **Do** say on every customer page that the card is valid only at Cannoleria Titulescu.
- **Do** write all UI text in Romanian, in sentence case.
- **Do** keep reduced-motion users on instant state changes; the stamp press and the card raise are the only choreographed motion.
- **Do** give every owner figure a period in its label and a one-line definition below it.
- **Do** show "Neconfigurat" for any rule the owner has not decided.
- **Do** put every owner status change, deactivation, customer block or unblock and QR change behind a confirmation panel: secondary "Renunță" first, then the primary or danger commit.
- **Do** draw charts in ink only, with the maximum labelled, the peak named only when unique, an honest empty block, and a visually hidden data table.
- **Do** treat the palette, fonts, raster logo, favicon and PWA icons as provisional, and change them only through the brand custom properties, the display font token and the icon files.

### Don't:
- **Don't** set orange text on white; it fails contrast.
- **Don't** add new brand colours, greys, fonts, logos or icon artwork; the official palette, fonts, SVG logo and square mark are still to come from the client.
- **Don't** use red for anything but errors and the owner danger button (pause, back to draft, deactivation, blocking a customer), or add green or amber states; success is the orange wash.
- **Don't** colour chart bars orange or highlight a bar; orange stays for the live state.
- **Don't** lift more than one card per screen, or add shadows outside the four in the vocabulary; figure cells, panels and confirmation panels stay flat.
- **Don't** add uppercase kickers or eyebrow labels above headings.
- **Don't** use an orange focus ring; it is below 3:1 on white.
