/**
 * REAL integration tests against a Supabase DEVELOPMENT project (real Auth, real
 * PostgREST, real JWTs). Skipped unless SUPABASE_INTEGRATION=1 and the variables
 * from .env.example are set. Never point this at production: it creates and then
 * deletes three test users and their employee rows.
 *
 *   SUPABASE_INTEGRATION=1 npm run test:integration
 *
 * Requires the migrations in supabase/migrations to be applied to that project.
 */
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

try {
  process.loadEnvFile(".env.local");
} catch {
  // no .env.local: rely on the shell environment
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const enabled = process.env.SUPABASE_INTEGRATION === "1" && Boolean(url && publishableKey && secretKey);

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
type TestUser = { email: string; password: string; authUserId: string; employeeId: string };

describe.skipIf(!enabled)("Supabase Auth + database authorization [real integration]", () => {
  let admin: SupabaseClient;
  const users: Record<"owner" | "staff" | "disabled", TestUser> = {} as never;

  async function createTestUser(role: "admin" | "staff", status: "active" | "disabled"): Promise<TestUser> {
    const email = `it-${randomUUID()}@example.test`;
    const password = `${randomUUID()}Aa1!`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    const { data: row, error: rowError } = await admin
      .from("employees")
      .insert({ auth_user_id: data.user.id, display_name: `IT ${role}`, role, status })
      .select("id")
      .single();
    if (rowError) throw rowError;
    return { email, password, authUserId: data.user.id, employeeId: row.id };
  }

  async function signedIn(user: TestUser) {
    const client = createClient(url!, publishableKey!, noSession);
    const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
    if (error) throw error;
    return client;
  }

  beforeAll(async () => {
    admin = createClient(url!, secretKey!, noSession);
    users.owner = await createTestUser("admin", "active");
    users.staff = await createTestUser("staff", "active");
    users.disabled = await createTestUser("staff", "disabled");
  });

  afterAll(async () => {
    for (const user of Object.values(users)) {
      await admin.from("employees").delete().eq("id", user.employeeId);
      await admin.auth.admin.deleteUser(user.authUserId);
    }
  });

  it("signs in an employee with valid credentials", async () => {
    const client = createClient(url!, publishableKey!, noSession);
    const { data, error } = await client.auth.signInWithPassword({ email: users.staff.email, password: users.staff.password });
    expect(error).toBeNull();
    expect(data.user?.id).toBe(users.staff.authUserId);
  });

  it("rejects invalid credentials", async () => {
    const client = createClient(url!, publishableKey!, noSession);
    const { data, error } = await client.auth.signInWithPassword({ email: users.staff.email, password: "wrong-password" });
    expect(error).not.toBeNull();
    expect(data.session).toBeNull();
  });

  it("denies the ledger API and tables to unauthenticated callers", async () => {
    const anon = createClient(url!, publishableKey!, noSession);
    const rpc = await anon.rpc("award_stamp", { p_qr_token: "x", p_idempotency_key: randomUUID() });
    expect(rpc.error?.message).toMatch(/permission denied/);
    const select = await anon.from("customers").select("id");
    expect(select.error?.message).toMatch(/permission denied/);
  });

  it("lets staff past authorization for stamps (fails later only because no program is active)", async () => {
    const staff = await signedIn(users.staff);
    const { error } = await staff.rpc("award_stamp", { p_qr_token: "x", p_idempotency_key: randomUUID() });
    expect(error?.message).toMatch(/program_not_active|card_not_found/);
  });

  it("keeps staff out of owner-only reversals", async () => {
    const staff = await signedIn(users.staff);
    const { error } = await staff.rpc("reverse_stamp_transaction", {
      p_transaction_id: randomUUID(),
      p_reason: "test",
      p_idempotency_key: randomUUID(),
    });
    expect(error?.message).toMatch(/not_authorized/);
  });

  it("lets the owner past authorization for reversals", async () => {
    const owner = await signedIn(users.owner);
    const { error } = await owner.rpc("reverse_stamp_transaction", {
      p_transaction_id: randomUUID(),
      p_reason: "test",
      p_idempotency_key: randomUUID(),
    });
    expect(error?.message).toMatch(/transaction_not_found/);
  });

  it("refuses operations from a disabled employee", async () => {
    const disabled = await signedIn(users.disabled);
    const { error } = await disabled.rpc("award_stamp", { p_qr_token: "x", p_idempotency_key: randomUUID() });
    expect(error?.message).toMatch(/not_authorized/);
    const { data } = await disabled.from("employees").select("id");
    expect(data).toEqual([]);
  });

  it("does not let an employee promote themselves or write the ledger directly", async () => {
    const staff = await signedIn(users.staff);
    const promote = await staff.from("employees").update({ role: "admin" }).eq("id", users.staff.employeeId).select();
    expect(promote.error?.message).toMatch(/permission denied/);
    const write = await staff.from("stamp_transactions").insert({ card_id: randomUUID(), program_id: randomUUID(), type: "earn", delta: 5 });
    expect(write.error?.message).toMatch(/permission denied/);
  });

  it("does not let the publishable key act as an employee without a session", async () => {
    const { error } = await createClient(url!, publishableKey!, noSession).rpc("reverse_stamp_transaction", {
      p_transaction_id: randomUUID(),
      p_reason: "test",
      p_idempotency_key: randomUUID(),
    });
    expect(error?.message).toMatch(/permission denied/);
  });
});
