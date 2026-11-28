---
name: Amici di Cannoleria
description: Digital loyalty card for Cannoleria Titulescu; a paper stamp card on any phone browser, for customers and counter staff.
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
    fontFamily: "system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1
    fontFeature: "tnum"
  headline:
    fontFamily: "system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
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
rounded:
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  full: "9999px"
spacing:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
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
  button-ink:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "12px 16px"
    width: "100%"
  input-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "0 16px"
    height: "48px"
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
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.2xl}"
    padding: "20px"
  stamp:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    size: "52px"
---

# Design System: Amici di Cannoleria

<!-- PROVISIONAL: palette and fonts come from the public Cannoleria website (computed styles, Nov 2026), not an official brand guide. The official palette, fonts and an SVG logo are still owed by the client. When they arrive, replace the three brand custom properties in src/app/globals.css and re-run /impeccable document. -->

## Overview

**Creative North Star: "The Counter Stamp Card"**

The interface is the paper loyalty card the shop would hand across the counter, rebuilt for a phone held in one hand. A white surface with ink type and hairline ink rules carries everything. Orange is the shop's one voice, and it marks what is live: the main action, a filled stamp, a reward you can use now, the current navigation item. Progress reads at a glance as stamped circles and tear-off tickets, not as a number in a grey form.

Density is low and touch targets are large: one narrow column (36rem for staff, 28rem for customers), buttons 48 to 80px tall, the stamp action pinned at the bottom in thumb reach. The UI is in Romanian throughout, and copy states outcomes plainly. Depth is mostly flat. One soft shadow lifts the stamp card, and nothing else is elevated.

All brand values are provisional. The system is built so that swapping the three brand custom properties (ink, surface, accent) re-skins every surface.

**Key Characteristics:**
- White surface, ink `#2d2d2d` text and rules made from translucent ink tints, orange `#ff9400` as fill only.
- System UI font stack. Tabular figures for counts, times and phone hints.
- Soft rounded corners (12px controls, 16px cards), full circles for stamps and chips.
- Signature objects: the stamp grid with dashed empty circles, and perforated reward tickets with notched stubs.
- One motion moment: the newly awarded stamp presses onto the card.

## Colors

The palette is one warm orange accent on white and near-black, with every intermediate grey made as a translucent ink tint rather than a separate grey token.

### Primary
- **Cannoleria Orange** (accent): fills the primary action, filled stamps, the active navigation underline, the scanner corner brackets, and link underlines (as a 2px decoration, never the text). As a wash, 15 to 20% orange on white marks success notices, the "Card scanat" chip and the stub of an available reward. 35% orange mixed with white is the text-selection colour. It is also the browser `accent-color` for checkboxes.
- **Orange Lift** (accent-hover): the hover state of the orange primary button, and nothing else.

### Neutral
- **Counter Ink** (ink): all text, the focus ring, the caret, the dark chips ("Găsit după telefon", "Fără QR"), the customer-side primary button fill, the scanner backdrop. Lower-emphasis roles use ink at reduced opacity, never a new grey: 70 to 75% for secondary text, 45% for placeholders, 25 to 30% for field strokes and empty stamp outlines, 15 to 20% for card and button borders, 10% for dividers, 5% for hover washes and neutral notices (including the program-in-draft notice).
- **Paper White** (surface): the page and every card, panel and field background. Also the text colour on ink fills.

### Status
- **Error Wash / Error Ink** (error-wash, error-ink): staff-side error notices, camera failures and a failed activity load, as a wash panel with dark red text and an alert icon.
- **Error Line** (error-line): customer-side field errors, invalid field strokes and placeholder-legal notices (dashed border).

### Named Rules
**The Orange Is a Fill Rule.** Orange never carries text on white; it is below 3:1 contrast there. It fills a shape and the text on it is ink. Where orange marks text (links, the active tab), it does so as an underline or border beneath ink text.

**The Ink Tint Rule.** Greys are ink at an opacity (5, 10, 15, 20, 25, 30, 45, 70, 75%). Do not add grey hex values; they would not follow a palette swap.

**The Status Is Only for Trouble Rule.** Red appears only for errors. Success uses the orange wash; drafts, disabled states and neutral notices use the ink wash.

## Typography

**Display Font:** system-ui (with Segoe UI, Roboto, Arial, sans-serif)
**Body Font:** the same stack
**Label/Mono Font:** the platform monospace, only for card codes and QR tokens

**Character:** A single native stack, chosen as a provisional placeholder until the client supplies brand fonts. Hierarchy comes from weight and size, not from a contrasting family.

### Hierarchy
- **Display** (700, 3rem, line-height 1, tabular figures): the stamp count on the staff card ("5"), set beside its "din 8 ștampile" qualifier at 1.125rem in 70% ink.
- **Headline** (600, 1.5rem, tight): the customer's name on the staff card and page greetings on customer surfaces ("Salut, Maria!"). Customer balance uses 1.875rem/600.
- **Title** (600, 1.125rem): section headings ("Recompense", "Activitate") and the primary button label. The full-width scan button goes up to 1.25rem.
- **Body** (400, 1rem, 1.5): running text, notices, list rows. Text fields set 1.125rem so typed values read easily.
- **Label** (500, 0.875rem): chips, navigation, metadata lines, helper text, day headings in the activity list. Small badges ("Anulată", "Fără QR") drop to 0.75rem.

### Named Rules
**The Tabular Figures Rule.** Every count, time, phone hint and card number uses tabular figures so values do not jitter when they change.

**The No Small Caps Rule.** Headings are sentence case in Romanian; there are no uppercase labels or tracked-out kickers above headings.

## Layout

One centred column on every viewport: staff 36rem (`max-w-xl`), customer 28rem (`max-w-md`), login 24rem, with 16px side padding. Wider screens add white space, not columns. Vertical rhythm is a 16px gap between blocks on staff and 24px on customer pages. Inside groups the gap is 8 to 12px, and cards pad 20px.

Pairs of secondary actions sit in a two-column grid with an 8px gap. On the staff card, the main action lives in a sticky bottom bar (95% white, light backdrop blur, hairline top rule) that respects the safe-area inset. From 640px up the bar stops bleeding to the edges and the stamp grid centres.

The stamp grid lays out at most five circles per row (52px max each, 10px gap), balancing rows for the owner's threshold. Short viewports (height 600px or less) tighten header padding, card padding and gaps so the action stays visible. The logo steps 112 / 128 / 150 / 176px by viewport.

## Elevation & Depth

Flat by default. Surfaces are separated by hairline ink borders (15% ink) and tonal washes, not shadows. The single exception is the staff stamp card, which carries one soft, downward shadow so it reads as the card being held up. The sticky action bar separates by translucency and blur rather than a shadow.

### Shadow Vocabulary
- **Held card** (`box-shadow: 0 6px 20px -12px rgb(45 45 45 / 0.35)`): the staff stamp card only.

### Named Rules
**The One Lifted Card Rule.** Only the customer's stamp card is lifted. Lists, panels, tickets and buttons stay flat.

## Shapes

Soft, friendly corners with a clear step: 8px for customer-side buttons, quiet links and inline code boxes; 12px for staff controls, fields, notices and reward tickets; 16px for cards, panels, the activity list and the camera frame. Circles are reserved for stamps, chips and the progress bar.

Two shapes are particular to this system. Stamps are circles with a 2px border: dashed 25% ink when empty, solid orange fill with an ink check when stamped. Reward tickets are bordered strips with a 56px stub, separated by a dashed 30% ink perforation, with semicircular notches (about 7px) cut out of the top and bottom edges at the perforation using a mask.

## Components

### Buttons
Large, full-width and tactile. Each one compresses slightly when pressed.
- **Shape:** gently rounded (12px on staff, 8px on customer forms).
- **Primary (staff):** orange fill, ink 600-weight label, 56px minimum height, line icon at left. The hero "Scanează cardul" variant is 80px tall with a 1.25rem label and a 28px icon.
- **Primary (customer):** ink fill with white label, 8px corners, 12px by 16px padding. The customer surfaces use this for sign-up and verification.
- **Secondary:** white with a 20% ink border, 48px tall, 500-weight label, ink 5% wash on hover.
- **Quiet:** text button with a 2px orange underline offset 4px, 44px tall, used for "Înapoi" and similar.
- **Icon button:** 44px square, 12px corners, ink 5% wash on hover, 0.95 press scale.
- **Hover / Focus / Active:** 150ms ease-out on transform and background. Press scales to 0.98. Focus is the global 2px ink outline offset 2px. Disabled primary goes to an ink 10% fill with 50% ink text; disabled secondary drops to 50% opacity.

### Chips
- **Style:** pill, 0.875rem/500, 4px by 12px padding. **Orange wash** (20% accent, ink text) for a scanned card. **Ink fill** (white text) for exceptional provenance: found by phone, stamped without QR. **Ink 10%** for a reversed operation.

### Cards / Containers
- **Corner Style:** 16px.
- **Background:** Paper White.
- **Shadow Strategy:** flat, except the stamp card (see Elevation).
- **Border:** 1px, 15% ink.
- **Internal Padding:** 20px (16px on short viewports).
- **Notices:** 12px-corner panels with 16px padding and a leading 22px icon. Success is a 15% orange wash, error uses Error Wash with Error Ink, and neutral or draft notices use a 5% ink wash. A confirmation step (for a reward) is a 2px solid ink border panel holding a Renunță / Confirmă pair.

### Inputs / Fields
- **Style:** white, 1px stroke at 25% ink (30% on customer forms), 12px corners, 48px minimum height, 1.125rem text, 45% ink placeholder. Code entry uses the monospace face. Labels sit above in 500 weight.
- **Focus:** the global 2px ink outline.
- **Error:** stroke and message in Error Line (customer forms).

### Navigation
- **Staff:** a tab row under the header, 0.875rem/500, 44px tall. The current tab has a 3px orange bottom border under ink text. Inactive tabs are 70% ink and go to full ink on hover. The header holds the logo, the employee name in 600 weight, the role in 70% ink, and a logout icon button, closed off by a 10% ink hairline.
- **Customer:** centred text links under the logo with a 2px orange underline.

### Stamp Card (signature)
The customer as a paper stamp card: name (headline) and the masked phone and card number in 70% ink, a provenance chip top-right, the display count, then the stamp grid. A newly awarded stamp plays `stamp-press`: it scales down from 1.45 at -12deg, overshoots to 0.94 at 2deg, and settles, over 320ms on `cubic-bezier(0.16, 1, 0.3, 1)`. It is instant under reduced motion, and the phone vibrates 60ms.

### Reward Ticket (signature)
A notched, perforated strip. The stub shows the required stamp count in bold tabular figures, with an orange wash when the reward is available and an ink 5% wash with 60% text when it is not. The body shows the name and a cost or shortfall line. On a scanned card, a secondary "Folosește" button with a gift icon sits at the right.

### Activity List
Grouped by day ("Azi", "Ieri", date) under 0.875rem/600 headings in 70% ink. Each group is a 16px-corner bordered list with 10% ink dividers. A row has the time in tabular figures, then customer and operation in 500 weight with the employee below, then trailing chips. A reversed row is struck through at 40% ink.

### Icons
Inline SVG line icons on a 24px grid, 1.75 stroke, round caps and joins, 22px by default, always in currentColor.

## Do's and Don'ts

### Do:
- **Do** put ink text on orange fills, and use orange as fill, border or 2px underline only.
- **Do** make every grey from ink at an opacity, so a palette swap carries through.
- **Do** keep touch targets at least 44px, primary actions at least 56px, and the staff main action pinned in thumb reach.
- **Do** use the global ink focus ring (2px, offset 2px) on every interactive element.
- **Do** use tabular figures for counts, times and identifiers.
- **Do** write all UI text in Romanian, in sentence case.
- **Do** keep reduced-motion users on instant state changes; the stamp press is the only choreographed motion.
- **Do** treat the palette, fonts and raster logo as provisional, and change them only through the three brand custom properties.

### Don't:
- **Don't** set orange text on white; it fails contrast.
- **Don't** add new brand colours, greys or logos; the official palette, fonts and SVG logo are still to come from the client.
- **Don't** use red for anything but errors, or add green or amber states; success is the orange wash.
- **Don't** add shadows beyond the single held-card shadow.
- **Don't** add uppercase kickers or eyebrow labels above headings.
- **Don't** use an orange focus ring; it is below 3:1 on white.
