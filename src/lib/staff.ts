import "server-only";
import type { Operation, ProgramState } from "@/lib/staff-view";
import { createClient } from "@/lib/supabase/server";

/** The live program's status for the dashboard header; "draft" when no program is active or paused. */
export async function getProgramState(): Promise<ProgramState> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("loyalty_programs")
    .select("status, name, stamp_threshold")
    .in("status", ["active", "paused"])
    .order("status")
    .limit(1);
  const row = data?.[0] as { status: "active" | "paused"; name: string; stamp_threshold: number | null } | undefined;
  return row ?? { status: "draft", name: null, stamp_threshold: null };
}

/** The location's latest operations (staff_recent_operations). null = could not be loaded. */
export async function getRecentOperations(): Promise<Operation[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("staff_recent_operations", { p_limit: 30 });
  return error ? null : ((data ?? []) as Operation[]);
}
