import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests of the PUBLIC pages against a local production build (`npm run test:e2e` builds
 * first). No Supabase project and no sessions: signed-in journeys are covered by the hosted suites
 * in tests/integration once the client's project exists. Browsers: `npx playwright install chromium`
 * (set PLAYWRIGHT_BROWSERS_PATH to keep them off a full system drive).
 */
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  // CI fails on a leftover test.only instead of silently running one test; no retries (a flaky test must be fixed).
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { baseURL: "http://localhost:3100", trace: "off" },
  webServer: {
    command: "npx next start -p 3100",
    url: "http://localhost:3100/api/health",
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
