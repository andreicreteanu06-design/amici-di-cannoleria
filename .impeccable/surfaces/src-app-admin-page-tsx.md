---
version: 1
slug: "src-app-admin-page-tsx"
primary_target: "src/app/admin/page.tsx"
related_targets: []
---

# Owner dashboard

Scope: /admin and its sections (program, rewards, customers, employees, analytics). Visitor mode: Operate. The owner of Cannoleria Titulescu configures and approves the loyalty program, manages rewards and staff, looks up customers and reads activity; on a laptop in the back office or on a phone between services.

Constraints: single location; every number from the database (admin_* functions, migration 900); no invented rules, rewards or statistics; "Neconfigurat" where the owner has not decided; offers, settings, double stamps and GDPR erasure are not built (no working back end) and are not shown as if they were.

Confirmed (2026-11-28): structure "program control centre", chosen by the user over list+detail and search-first. Employees are added by linking an Auth account the owner created in Supabase; live rules change via pause -> back to draft -> re-approve.

## Direction contract

THESIS: The owner's home is the program's own lifecycle: a graphite card walks Ciornă -> Reguli -> Recompense -> Aprobare -> Activ and says what is missing next. It refuses the SaaS default of a grid of KPI tiles with a chart on top.

OWN-WORLD: The Phase 5 world: white ground, ink #2d2d2d type, ink-tint greys (secondary text at 72% minimum), orange #ff9400 only as fill for the live state, graphite held card, perforated reward tickets, Bricolage Grotesque for titles and figures, system UI for controls, 12-16px corners, 56px primary actions, orange underline for the current navigation item.

STORY: The owner sees at once whether the program is in draft, active or paused and what is left to do, opens the step, enters their own rules, approves them explicitly, and later checks customers, staff and activity without a developer.

FIRST VIEWPORT: Desktop: left rail (logo, sections, account, link to Ghișeu); main column opens with the page title and the graphite lifecycle card full width (status chip, five steps with done/missing marks, one primary action for the next step); below it four figure cells with one-line definitions and the recent activity list. Phone: header plus scrollable section tabs, the lifecycle card first.

FORM: Program control centre, position 3 on my ordered list (sidebar overview, top-tabs, control centre, command-first, list+detail, tile grid, activity-first). Signature: the lifecycle card whose steps fill in as the owner completes them; approval happens in an explicit confirmation panel listing every rule. seed: 609b390348113b2f

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
