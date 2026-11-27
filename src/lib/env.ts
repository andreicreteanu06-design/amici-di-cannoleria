import { z } from "zod";

/**
 * Environment configuration, validated with Zod.
 *
 * Validation runs when a getter is called, not at import time, so the app
 * builds without credentials and fails with a clear message only when a
 * Supabase client is actually needed.
 */

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(1),
});

export type PublicEnv = z.infer<typeof publicSchema>;

function fail(error: z.ZodError): never {
  const names = error.issues.map((issue) => issue.path.join(".")).join(", ");
  throw new Error(`Missing or invalid environment variables: ${names}. See .env.example.`);
}

/** Safe for browser and server. NEXT_PUBLIC_* values are inlined at build time, so they must be read literally. */
export function getPublicEnv(): PublicEnv {
  const parsed = publicSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  return parsed.success ? parsed.data : fail(parsed.error);
}

/** Server only. Imported solely from server-only modules (see lib/supabase/admin.ts). */
export function getServerEnv(): PublicEnv & z.infer<typeof serverSchema> {
  const parsed = serverSchema.safeParse({
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
  });
  return { ...getPublicEnv(), ...(parsed.success ? parsed.data : fail(parsed.error)) };
}

/** True when the public Supabase variables are present and valid. Never returns values. */
export function isSupabaseConfigured(): boolean {
  return publicSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  }).success;
}
