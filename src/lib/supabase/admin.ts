import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";

/**
 * Privileged Supabase client using the secret key. BYPASSES Row Level Security.
 *
 * Only for trusted server code that has already checked who is calling and what
 * they may do. `server-only` makes the build fail if this is imported from client code.
 */
export function createAdminClient() {
  const env = getServerEnv();
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
