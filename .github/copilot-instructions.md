# Instructions for GitHub Copilot (chat and code review)

Amici di Cannoleria: digital loyalty card for one pastry shop in Bucharest. Next.js 16 App Router (read `node_modules/next/dist/docs` before using an API; it differs from older versions), TypeScript strict, Tailwind 4, Supabase Postgres + Auth, Zod, Vitest, Playwright. UI copy is Romanian; code, comments and docs are English.

Rules for any suggestion or review:

- Never weaken security: Row Level Security, SECURITY DEFINER functions with a fixed `search_path`, the append-only ledger, the Content-Security-Policy (`src/lib/csp.ts`), server-side role checks in `src/lib/*-actions.ts`.
- Content-Security-Policy (phase 8C): every page gets its policy from `src/proxy.ts`, with a fresh nonce per request and `'strict-dynamic'`; `next.config.ts` only covers static files and allows no inline script there (so `public/offline.html` has no inline handlers; its retry control is a plain link). Do not remove the nonce or `'strict-dynamic'`, and do not add `'unsafe-inline'` to `script-src`, without a written analysis and the owner's approval.
- Keep `cacheComponents` off in `next.config.ts`: its prerendered static shells cannot carry the request nonce, so Next.js scripts would be blocked (see `docs/ARCHITECTURE.md`). Likewise no `use cache`, and the root layout keeps `await connection()` so every page renders per request.
- Never edit applied migrations in `supabase/migrations/`; a change is a new migration.
- No secrets in code, logs, workflows or artifacts. The app never uses the Supabase secret key; only the hosted tests do, in their own manual workflow.
- No invented commercial rules, legal text, prices or brand colours (see `DESIGN.md`).
- Smallest change that fully solves the task; no new dependency for a few lines.
- Proof is `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:e2e`. A review comment should name the failing case and the fix.

Claude Code is the main development agent. Do not change files it is working on; propose changes for review instead.
