# GitHub: CI, dependencies, repository settings

State on 8 Dec 2026 (Phase 8B.5). The repository is local only: no remote, nothing pushed. Everything below takes effect once the owner creates a **private** repository and pushes `main`. Plan figures come from GitHub's docs on that date and change often: check the linked pages before relying on them.

## 1. Workflows

| File | Runs on | Needs | What it does |
| --- | --- | --- | --- |
| `.github/workflows/ci.yml` | every pull request, every push to `main` | nothing (no secrets) | `npm ci`, `git diff --check` on the whole tree, typecheck, lint, `npm test` (unit, mocked and local PostgreSQL 17 tests; hosted suites skip), `next build`, Playwright on that build (Chromium). Uploads `test-results/` for 7 days only when something fails |
| `.github/workflows/hosted-integration.yml` | manual only (Actions → Hosted Supabase tests → Run workflow) | the `amici-dev` environment secrets (section 3) | `npm run test:integration` against the **development** project. Without the secrets it ends with a notice naming what is missing and runs no test |

Design choices:

- Read-only `GITHUB_TOKEN` (`contents: read`), `persist-credentials: false`, actions pinned to a full commit SHA (Dependabot keeps them current), no `pull_request_target`, no `${{ github.event.* }}` in shell steps.
- Node 26, the version tested locally and Vercel's default for new projects.
- npm cache through `actions/setup-node`; no other cache, so a pull request cannot plant files for a later `main` run.
- A newer push cancels the CI run in progress; hosted runs queue and are never cancelled midway (they create and clean up fixtures).
- Timeouts: CI 25 minutes, hosted 20.
- The public build has no Supabase variables, exactly like local runs; the CSP then allows `connect-src 'self'` only.
- `tests/db/global-setup.ts` sets `autoRehydrateSymlinks`: npm 11 skips dependency install scripts, and the Linux PostgreSQL binaries need their symlinks recreated. Windows never needed it, so **this only gets proven on the first GitHub run**.
- Playwright refuses a leftover `test.only` when `CI` is set; Vitest does the same by default. No retries: a flaky test gets fixed, not retried.

The same sequence passes locally: `npm ci && git diff --check "$(git hash-object -t tree /dev/null)" HEAD && npm run typecheck && npm run lint && npm test && npm run build && npx playwright test`.

## 2. Repository settings (owner, after creating the repository)

- [ ] **Private** repository on the personal account. Never make it public: the code and the docs describe security controls.
- [ ] Settings → Rules → Rulesets → new branch ruleset for `main` (rulesets work on private repositories with GitHub Pro): require a pull request before merging (0 approvals while one person works on it: you cannot approve your own PR), require the status check **Typecheck, lint, tests, build, browser tests**, block force pushes, restrict deletions.
- [ ] Settings → Code security: turn on **Dependabot alerts** and **Dependabot security updates** (free on private repositories). `.github/dependabot.yml` adds weekly npm and monthly Actions version updates, one week after each release, as pull requests only.
- [ ] Settings → Environments → `amici-dev`: deployment branches = `main` only, then the secrets of section 3. Required reviewers on environments in private repositories need GitHub Enterprise, so the manual trigger is the gate.
- [ ] Settings → Actions → General: allow GitHub-made actions only (all workflow actions are `actions/*`); workflow permissions "Read repository contents".
- [ ] No CODEOWNERS for now: one owner, and it would only request your own review.

Not available on a personal private repository with GitHub Pro (checked in GitHub's docs on 8 Dec 2026): **CodeQL code scanning** and **secret scanning / push protection** need GitHub Code Security or Secret Protection, sold for organizations on Team or Enterprise. Until then: `.env*` stays gitignored, CI needs no secrets, and the hosted secrets live only in the `amici-dev` environment. If the project moves to an organization with Code Security, add GitHub's default CodeQL setup (JavaScript/TypeScript, plus Actions).

## 3. Hosted test secrets (`amici-dev` environment)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_URL`, `SUPABASE_TEST_PHONE`, `SUPABASE_TEST_OTP`, `SUPABASE_TEST_PHONE_2`, `SUPABASE_TEST_OTP_2`: values from amici-dev per [SUPABASE-SETUP.md](SUPABASE-SETUP.md) sections 2 and 10. **Never amici-prod values.** The secret key exists only in the test step and only for test setup; the public CI never sees it.

## 4. Coverage

`npm run test:coverage` writes a local report to `coverage/` (gitignored). Measured on 8 Dec 2026: all of `src` 38.8% statements; `src/lib` (server actions, guards, validation, CSP) **85.1% statements, 78.7% branches, 83% functions, 86.7% lines**. Pages and components show 0% because Playwright tests them and V8 coverage does not see it; SQL functions are tested by `tests/db` and are not measured at all. `src/lib/admin.ts` and `src/lib/staff.ts` (Supabase data loaders) are covered only by the hosted suites.

Recommendation, not switched on: thresholds for `src/lib/**` only, just under today's values (statements 80, branches 75, functions 80, lines 80), raised as tests grow. No global threshold, since it would measure the UI that Playwright covers.

**Codecov: not added.** Uploading means installing its GitHub app with access to the private code and sending line-level reports to a third party, which needs the owner's decision. Its free plan has limits on private uploads, and I could not confirm it is in the Student Pack. The local report answers the same question for one developer.

## 5. GitHub Copilot

On 8 Dec 2026 this machine had no Copilot: no VS Code extension, no `gh` CLI, no Copilot CLI. Claude Code therefore cannot hand it work. Once Copilot is set up, `.github/copilot-instructions.md` gives it the project rules. Copilot code review on github.com (and Copilot Chat in VS Code) read that file. One agent changes files at a time; Claude Code reviews anything Copilot proposes before it is merged.

Manual review prompt (paste into Copilot Chat with the files attached):

> Review `.github/workflows/ci.yml`, `.github/workflows/hosted-integration.yml` and `.github/dependabot.yml` for this private Next.js 16 + Supabase repository. Check: (1) every action pinned to a full SHA that matches the version comment; (2) no untrusted input (`github.event.*`, branch names, PR titles) reaches a shell `run:`; (3) `GITHUB_TOKEN` permissions are minimal; (4) secrets appear only in the hosted test step and can never be printed; (5) `pull_request` from forks cannot reach secrets; (6) caches and artifacts cannot carry files from a PR into a `main` run; (7) timeouts and concurrency are sensible; (8) the Dependabot keys are valid. Report each problem with the line and a concrete fix. Do not suggest deploy steps or new services.

## 6. Plans and costs (from GitHub's docs, 8 Dec 2026; not checked against this account)

| Tool | What it gives | Limits / cost | Fit |
| --- | --- | --- | --- |
| GitHub Actions (GitHub Pro) | hosted runners for private repositories | 3,000 minutes a month on Pro in the billing reference (one GitHub page now shows a dollar-based compute allowance instead: check Settings → Billing); usage beyond it is billed only if a budget above $0 is set | yes: one CI run is a single Linux job |
| Dependabot alerts and updates | vulnerability alerts, update PRs | free | yes |
| Rulesets / required checks | protect `main` | included in Pro for private repositories | yes |
| Codespaces | cloud dev machine | 180 core-hours and 20 GB a month on Pro | optional; the project runs locally |
| Copilot Student | completions, chat, agent | free while verified as a student; monthly premium allowance, which changed several times in 2026 | optional reviewer (section 5) |
| GitHub Models | hosted AI models | free tier, rate-limited | not needed: no AI features in scope |
| CodeQL, secret scanning on private repos | static analysis, secret detection | organizations on Team/Enterprise with Code Security / Secret Protection | not available here |
| Codecov | hosted coverage reports | free plan with private-upload limits; third-party access to code | not added (section 4) |

Third-party Student Pack offers (Sentry, Datadog, 1Password, …) change and need the owner's signed-in account to confirm: none is connected.
