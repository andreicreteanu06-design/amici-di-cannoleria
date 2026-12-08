@AGENTS.md

## Graphify in this project

Read with the graphify section in AGENTS.md. The graph is a map for finding code, not proof of what the code does.

**What is in it.** `graphify-out/graph.json` (+ `graph.html`, `GRAPH_REPORT.md`), built locally with Graphify 0.9.128 (`graphifyy` on PyPI) from `src/`, `tests/`, `supabase/migrations/` and config files by AST only (`graphify extract . --code-only`, no LLM). Scope rules: `.gitignore` + `.graphifyignore`. The Markdown docs are **not** in the graph: read them in `docs/` (README, DESIGN.md, AUTH, CUSTOMER, ADMIN, DATABASE, SUPABASE-SETUP, STAFF, GDPR).

**Orient first.** `graphify def NAME`, `graphify callers NAME`, `graphify outline FILE`, `graphify explain "public.fn()"` / `"public.table"` (use `--all`), `graphify query "<words>"`, `graphify path "A" "B"`. SQL names carry their schema: `public.award_stamp()`, `private.is_admin()`, `public.loyalty_programs`.

**Known blind spots: check the source for these.**
1. The app calls the database as text (`supabase.rpc("award_stamp", …)`), so TypeScript is **not linked** to SQL functions. App callers of a database function: `grep -rn 'rpc("award_stamp"' src`. Database side: `graphify explain "public.award_stamp()"`.
2. Calls **between SQL functions are not captured** (only trigger → function). Authorization inside function bodies (`private.require_employee`, `private.is_admin()`, `private.current_customer_id()`) is invisible to the graph: read the migration.
3. PL/pgSQL variables (`v_card`, `v_prog`…) show up as nodes with `writes_to` edges; ignore them.
4. `graphify affected "public.<table>"` follows foreign keys only; `graphify explain "public.<table>" --all` also lists the functions that read and write it.
5. Edges are `EXTRACTED` (written in the source) or `INFERRED` (resolved by Graphify, about 1%). Treat INFERRED as a lead, not a fact.

**Security-sensitive work** (auth, RLS, grants, the ledger, QR tokens, migrations, consents): use the graph only to locate files, then read the source and run `npm test` (the database tests are the proof).

**Keep it fresh.** After code or migration changes: `graphify update .` (AST only, no cost; add `--force` after deleting code). Not needed for documentation-only changes. Do not run `graphify extract` without `--code-only` and do not run `/graphify` on the docs without the owner's approval: the document pass sends file contents to an LLM. `graphify-out/` is generated locally and not committed.
