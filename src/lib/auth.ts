import "server-only";
import { redirect } from "next/navigation";
import { hasRecoveryProof, RECOVERY_WINDOW_SECONDS } from "@/lib/recovery-proof";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "staff";
export type Employee = { id: string; displayName: string; role: Role };

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * True when the verified `amr` claim says the session's CURRENT sign-in is a password. Supabase lists `amr`
 * most recent first as {method, timestamp}; the latest timestamp decides (not the order), and every entry with
 * it must be "password". Missing or malformed claims are refused. Same rule as private.is_password_session()
 * in the database (migration 1400).
 */
export function isPasswordSession(amr: unknown): boolean {
  if (!Array.isArray(amr) || amr.length === 0) return false;
  const entries = amr as { method?: unknown; timestamp?: unknown }[];
  const valid = entries.every(
    (e) => e !== null && typeof e === "object" && typeof e.method === "string" && typeof e.timestamp === "number" && Number.isFinite(e.timestamp),
  );
  if (!valid) return false;
  const latest = Math.max(...entries.map((e) => e.timestamp as number));
  return entries.every((e) => e.timestamp !== latest || e.method === "password");
}

/**
 * The signed-in, active employee, or null.
 * Identity comes from the verified Supabase JWT (getClaims); role and status come
 * from the employees table on every call, never from the token or the client.
 * Staff and owner sign in only with a password: a session opened by a recovery link, a magic link or an
 * OTP is a full Supabase session, but it gets no staff or owner access here (HIGH-03, H-1).
 */
export async function getCurrentEmployee(supabase?: SupabaseServerClient): Promise<Employee | null> {
  const client = supabase ?? (await createClient());
  const { data, error } = await client.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId || !isPasswordSession(data.claims.amr)) return null;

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

// What Supabase Auth records in `amr` for a verified recovery link: "otp" (auth source, verify.go: a token_hash
// verification issues an OTP session); its docs also list "recovery". A sign-in method, never proof on its own.
const RECOVERY_METHODS = new Set(["otp", "recovery"]);

/** True when the verified `amr` claim holds a recovery-type sign-in from the last 15 minutes. */
export function hasFreshRecoveryMethod(amr: unknown, now = Date.now()): boolean {
  const t = now / 1000;
  return (
    Array.isArray(amr) &&
    amr.some(
      (entry) =>
        RECOVERY_METHODS.has(entry?.method) &&
        typeof entry.timestamp === "number" &&
        entry.timestamp <= t + 60 && // small clock skew between Supabase and the app
        t - entry.timestamp < RECOVERY_WINDOW_SECONDS,
    )
  );
}

/**
 * Whether the signed-in account belongs to an active employee, whatever the sign-in method. The recovery
 * flow's only employee check: a database function that answers true/false for the caller alone (migration
 * 1400). It opens no employee data and no staff function; those need a password session.
 */
export async function isActiveEmployeeAccount(client: SupabaseServerClient): Promise<boolean> {
  const { data, error } = await client.rpc("current_user_is_active_employee");
  return !error && data === true;
}

/**
 * Whether this session may set a new password: a verified JWT (getClaims) with a user and a session id; a
 * recovery-type `amr` entry under 15 minutes old; the app's signed proof cookie for that same user and
 * session (lib/recovery-proof.ts); an active employee account. Used by the new-password page and,
 * independently, by the action that changes the password. Grants nothing else.
 */
export async function hasRecoveryAccess(supabase?: SupabaseServerClient): Promise<boolean> {
  const client = supabase ?? (await createClient());
  const { data, error } = await client.auth.getClaims();
  const claims = data?.claims;
  const sid = claims?.session_id;
  if (error || !claims?.sub || typeof sid !== "string" || !sid) return false;
  if (!hasFreshRecoveryMethod(claims.amr)) return false;
  if (!(await hasRecoveryProof({ sub: claims.sub, sid }))) return false;
  return isActiveEmployeeAccount(client);
}

/** Page guard for /login/parola-noua: only a fresh recovery of an active employee, with the proof, sees the form. */
export async function requireRecoverySession(): Promise<void> {
  if (!(await hasRecoveryAccess())) redirect("/login?eroare=link");
}
