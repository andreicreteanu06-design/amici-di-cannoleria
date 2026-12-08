import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "staff";
export type Employee = { id: string; displayName: string; role: Role };

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * The signed-in, active employee, or null.
 * Identity comes from the verified Supabase JWT (getClaims); role and status come
 * from the employees table on every call, never from the token or the client.
 */
export async function getCurrentEmployee(supabase?: SupabaseServerClient): Promise<Employee | null> {
  const client = supabase ?? (await createClient());
  const { data, error } = await client.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) return null;

  const { data: row } = await client
    .from("employees")
    .select("id, display_name, role")
    .eq("auth_user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return row ? { id: row.id, displayName: row.display_name, role: row.role as Role } : null;
}

/** Page guard: redirects to /login without an active employee, and to /staff when the role is not allowed. */
export async function requireEmployee(allowed: readonly Role[]): Promise<Employee> {
  const employee = await getCurrentEmployee();
  if (!employee) redirect("/login");
  if (!allowed.includes(employee.role)) redirect("/staff");
  return employee;
}

/** Page guard for /login/parola-noua: only the session opened by a recovery link may see the form. */
export async function requireRecoverySession(): Promise<void> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login?eroare=link");
}
