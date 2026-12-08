/**
 * Shared setup for the REAL integration tests against a hosted Supabase DEVELOPMENT project
 * (never production: they leave test rows behind, and the ledger is append-only).
 * Variables come from .env.local or the shell; see .env.example and docs/SUPABASE-SETUP.md section 9.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, it } from "vitest";

try {
  process.loadEnvFile(".env.local");
} catch {
  // no .env.local: rely on the shell environment
}

export const env = process.env;
export const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const BASE = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];

/**
 * describe() for a hosted suite. Without SUPABASE_INTEGRATION=1 and the listed variables:
 * `npm test` shows the suite as skipped, with what is missing in its name;
 * `npm run test:integration` (SUPABASE_INTEGRATION_REQUIRED=1) fails, so a run never passes empty.
 */
export function describeHosted(name: string, vars: string[], suite: () => void) {
  const missing = [
    ...(env.SUPABASE_INTEGRATION === "1" ? [] : ["SUPABASE_INTEGRATION=1"]),
    ...[...BASE, ...vars].filter((v) => !env[v]),
  ];
  const title = `${name} [hosted Supabase]`;
  if (missing.length === 0) return describe(title, suite);
  if (env.SUPABASE_INTEGRATION_REQUIRED === "1") {
    return describe(title, () => {
      it("has its configuration", () => {
        throw new Error(`Missing ${missing.join(", ")}. See .env.example and docs/SUPABASE-SETUP.md section 9.`);
      });
    });
  }
  return describe.skip(`${title} (skipped: needs a Supabase development project; missing ${missing.join(", ")})`, suite);
}

/** A client with the publishable key and no stored session, like a browser that just opened the app. */
export const publicClient = (): SupabaseClient => createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, noSession);

/** Secret-key client for TEST SETUP only (creating Auth users and fixtures); the app never uses it. */
export const secretClient = (): SupabaseClient => createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, noSession);
