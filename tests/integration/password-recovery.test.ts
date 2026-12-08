/**
 * REAL integration test of the staff password recovery on a hosted Supabase DEVELOPMENT project.
 * The email itself is not sent: the test gets the recovery link's token from the Admin API
 * (generateLink, test setup only) and then does exactly what /auth/confirm and /login/parola-noua
 * do with the publishable key: verify the token_hash, set the new password, sign in with it.
 * Not covered here: the email template and SMTP delivery (check by hand, docs/SUPABASE-SETUP.md).
 * Test data: one "it-<run>-reset@example.test" employee, deleted at the end (it has no ledger rows).
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeHosted, publicClient, secretClient } from "./hosted";

describeHosted("staff password recovery", ["SUPABASE_SECRET_KEY"], () => {
  const run = randomUUID().slice(0, 8);
  const email = `it-${run}-reset@example.test`;
  const oldPassword = `${randomUUID()}Aa1!`;
  const newPassword = `${randomUUID()}Bb2!`;
  let admin: SupabaseClient;
  let authUserId: string;
  let employeeId: string;

  const recoveryToken = async () => {
    const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
    if (error) throw error;
    return data.properties.hashed_token;
  };

  beforeAll(async () => {
    admin = secretClient();
    const { data, error } = await admin.auth.admin.createUser({ email, password: oldPassword, email_confirm: true });
    if (error) throw error;
    authUserId = data.user.id;
    const { data: row, error: rowError } = await admin
      .from("employees")
      .insert({ auth_user_id: authUserId, display_name: `IT reset ${run}`, role: "staff" })
      .select("id")
      .single();
    if (rowError) throw rowError;
    employeeId = row.id;
  });

  afterAll(async () => {
    if (employeeId) await admin.from("employees").delete().eq("id", employeeId);
    if (authUserId) await admin.auth.admin.deleteUser(authUserId);
  });

  it("refuses a made-up recovery token and gives no session", async () => {
    const client = publicClient();
    const { data, error } = await client.auth.verifyOtp({ type: "recovery", token_hash: "0".repeat(56) });
    expect(error).not.toBeNull();
    expect(data.session).toBeNull();
  });

  it("opens a session from the recovery token, sets the new password, and the old one stops working", async () => {
    const client = publicClient();
    const tokenHash = await recoveryToken();
    const { data, error } = await client.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
    expect(error).toBeNull();
    expect(data.user?.id).toBe(authUserId);
    expect((await client.auth.updateUser({ password: newPassword })).error).toBeNull();

    expect((await publicClient().auth.signInWithPassword({ email, password: oldPassword })).error).not.toBeNull();
    const signedIn = publicClient();
    expect((await signedIn.auth.signInWithPassword({ email, password: newPassword })).error).toBeNull();
    // Still the same employee, still checked by the database.
    expect((await signedIn.from("employees").select("id").eq("id", employeeId)).data).toEqual([{ id: employeeId }]);

    // A token works once.
    expect((await publicClient().auth.verifyOtp({ type: "recovery", token_hash: tokenHash })).error).not.toBeNull();
  });

  it("gives a disabled employee a session but no staff rights", async () => {
    await admin.from("employees").update({ status: "disabled" }).eq("id", employeeId);
    const client = publicClient();
    expect((await client.auth.verifyOtp({ type: "recovery", token_hash: await recoveryToken() })).error).toBeNull();
    expect((await client.rpc("staff_recent_operations", { p_limit: 5 })).error?.message).toMatch(/not_authorized/);
  });
});
