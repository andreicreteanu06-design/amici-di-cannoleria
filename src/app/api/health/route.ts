import { connection } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";

/** Liveness check. Reports whether Supabase is configured, never the values. */
export async function GET() {
  await connection(); // evaluate at request time, not frozen at build time
  return Response.json({ status: "ok", supabaseConfigured: isSupabaseConfigured() });
}
