import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

/** `npm run test:integration`: only the hosted Supabase suites, and they fail instead of skipping when unconfigured. */
export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
      "server-only": resolve(__dirname, "tests/stubs/empty.ts"),
    },
  },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    env: { SUPABASE_INTEGRATION_REQUIRED: "1" },
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
