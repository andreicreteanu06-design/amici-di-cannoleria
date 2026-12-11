/**
 * REAL integration test of the staff password recovery on a hosted Supabase DEVELOPMENT project.
 * The email itself is not sent: the test gets the recovery link's token from the Admin API
 * (generateLink, test setup only) and then does what /auth/confirm and /login/parola-noua do with the
 * publishable key: verify the token_hash, set the new password, sign in with it.
 *
 * NOT RUN YET: no hosted project exists (docs/SUPABASE-SETUP.md section 10). Besides the flow, these tests
 * check the Supabase facts the app's recovery check relies on (HIGH-03): what `amr` a recovery session
 * carries, what "Require current password when updating" (auth.email.require_current_password) does and
 * does not block, that a password change ends the other sessions, what a ban does to a recovery link, and
 * that a recovery-link or magic-link session of an active employee gets no staff rights (migration 1400).
 * Not covered here: the email template, SMTP delivery and the 15-minute proof cookie (mocked tests).
 * Test data: "it-<run>-reset@" (an employee) and "it-<run>-nopass@" (no employee), both deleted at the end.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeHosted, publicClient, secretClient } from "./hosted";

type Amr = { method: string; timestamp: number }[];
const claimsOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")) as { amr: Amr; session_id: string; sub: string };
const nowSec = () => Math.floor(Date.now() / 1000);

describeHosted("staff password recovery", ["SUPABASE_SECRET_KEY"], () => {
  const run = randomUUID().slice(0, 8);
  const email = `it-${run}-reset@example.test`;
  const noPasswordEmail = `it-${run}-nopass@example.test`;
  let password = `${randomUUID()}Aa1!`; // the account's password as the tests change it
  const fresh = () => `${randomUUID()}Bb2!`;
  let admin: SupabaseClient;
  let authUserId: string;
  let noPasswordUserId: string | undefined;
  let employeeId: string;

  const tokenFor = async (type: "recovery" | "magiclink", address = email) => {
    const { data, error } = await admin.auth.admin.generateLink({ type, email: address });
    if (error) throw error;
    return data.properties.hashed_token;
  };
  /** A client holding the session that /auth/confirm would get from a recovery link. */
  const recoverySession = async () => {
    const client = publicClient();
    const { data, error } = await client.auth.verifyOtp({ type: "recovery", token_hash: await tokenFor("recovery") });
    if (error) throw error;
    return { client, session: data.session! };
  };
  const passwordSession = async () => {
    const client = publicClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return { client, session: data.session! };
  };

  beforeAll(async () => {
    admin = secretClient();
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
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
    if (noPasswordUserId) await admin.auth.admin.deleteUser(noPasswordUserId);
  });

  it("refuses a made-up recovery token and gives no session", async () => {
    const client = publicClient();
    const { data, error } = await client.auth.verifyOtp({ type: "recovery", token_hash: "0".repeat(56) });
    expect(error).not.toBeNull();
    expect(data.session).toBeNull();
  });

  it("records a recovery link as a fresh 'otp' sign-in and a password sign-in as 'password' (the app's amr check)", async () => {
    const recovery = claimsOf((await recoverySession()).session.access_token);
    expect(recovery.amr).toHaveLength(1);
    expect(["otp", "recovery"]).toContain(recovery.amr[0].method); // source: "otp"; docs: "recovery"
    expect(Math.abs(nowSec() - recovery.amr[0].timestamp)).toBeLessThan(60);
    expect(recovery.session_id).toEqual(expect.any(String));
    const normal = claimsOf((await passwordSession()).session.access_token);
    expect(normal.amr.map((a) => a.method)).toEqual(["password"]);
    expect(normal.session_id).not.toBe(recovery.session_id);
  });

  it("opens a session from the recovery token, sets the new password, ends the other sessions; the token works once", async () => {
    const before = await passwordSession(); // e.g. another device signed in earlier
    const tokenHash = await tokenFor("recovery");
    const client = publicClient();
    const { data, error } = await client.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
    expect(error).toBeNull();
    expect(data.user?.id).toBe(authUserId);
    const next = fresh();
    expect((await client.auth.updateUser({ password: next })).error).toBeNull();

    expect((await publicClient().auth.signInWithPassword({ email, password })).error).not.toBeNull();
    password = next;
    const signedIn = publicClient();
    expect((await signedIn.auth.signInWithPassword({ email, password })).error).toBeNull();
    // Still the same employee, still checked by the database.
    expect((await signedIn.from("employees").select("id").eq("id", employeeId)).data).toEqual([{ id: employeeId }]);
    // The session from before the change cannot be renewed: Supabase logged out every other session.
    expect((await before.client.auth.refreshSession({ refresh_token: before.session.refresh_token })).error).not.toBeNull();
    // A token works once.
    expect((await publicClient().auth.verifyOtp({ type: "recovery", token_hash: tokenHash })).error).not.toBeNull();
  });

  it("gives a recovery-link session of an active employee no staff rights, only the yes/no employee check", async () => {
    const { client } = await recoverySession();
    expect((await client.rpc("staff_recent_operations", { p_limit: 5 })).error?.message).toMatch(/not_authorized/);
    expect((await client.from("employees").select("id")).data).toEqual([]);
    expect((await client.from("rewards").select("id")).data).toEqual([]);
    expect((await client.rpc("current_user_is_active_employee")).data).toBe(true);
    // The same account signed in with its password keeps every staff right.
    const normal = (await passwordSession()).client;
    expect((await normal.rpc("staff_recent_operations", { p_limit: 5 })).error).toBeNull();
    expect((await normal.from("employees").select("id")).data).toEqual([{ id: employeeId }]);
  });

  it("gives a magic-link session of an active employee no staff rights", async () => {
    const client = publicClient();
    const { data, error } = await client.auth.verifyOtp({ type: "magiclink", token_hash: await tokenFor("magiclink") });
    expect(error).toBeNull();
    expect(claimsOf(data.session!.access_token).amr[0].method).not.toBe("password");
    expect((await client.rpc("staff_recent_operations", { p_limit: 5 })).error?.message).toMatch(/not_authorized/);
    expect((await client.from("employees").select("id")).data).toEqual([]);
  });

  it("[project setting] with 'Require current password when updating' ON, a normal session needs the current password and a recovery session does not", async () => {
    const { client } = await passwordSession();
    const without = await client.auth.updateUser({ password: fresh() });
    expect(without.error?.code).toBe("current_password_required");
    const wrong = await client.auth.updateUser({ password: fresh(), current_password: "not-the-password-1" });
    expect(wrong.error?.code).toBe("current_password_invalid");
    let next = fresh();
    expect((await client.auth.updateUser({ password: next, current_password: password })).error).toBeNull();
    password = next;

    const recovery = await recoverySession();
    next = fresh();
    expect((await recovery.client.auth.updateUser({ password: next })).error).toBeNull();
    password = next;
  });

  it("[documented limit] lets an account with no password yet set one from any OTP session, setting ON or not", async () => {
    const { data, error } = await admin.auth.admin.createUser({ email: noPasswordEmail, email_confirm: true });
    if (error) throw error;
    noPasswordUserId = data.user.id;
    const client = publicClient();
    const otp = await client.auth.verifyOtp({ type: "magiclink", token_hash: await tokenFor("magiclink", noPasswordEmail) });
    expect(otp.error).toBeNull();
    expect((await client.auth.updateUser({ password: fresh() })).error).toBeNull();
  });

  it("gives a disabled employee a session but no staff rights; only a ban stops the recovery link itself", async () => {
    await admin.from("employees").update({ status: "disabled" }).eq("id", employeeId);
    const { client } = await recoverySession();
    expect((await client.rpc("staff_recent_operations", { p_limit: 5 })).error?.message).toMatch(/not_authorized/);
    // Supabase itself still accepts the new password from that session: the app refuses it (hasRecoveryAccess),
    // a direct API call does not. Deactivation should therefore also ban the Auth user (docs/AUTH.md).
    const next = fresh();
    expect((await client.auth.updateUser({ password: next })).error).toBeNull();
    password = next;

    expect((await admin.auth.admin.updateUserById(authUserId, { ban_duration: "1h" })).error).toBeNull();
    // Either no link is issued for a banned user, or its token opens no session.
    const link = await admin.auth.admin.generateLink({ type: "recovery", email });
    const banned = link.error ? null : await publicClient().auth.verifyOtp({ type: "recovery", token_hash: link.data.properties.hashed_token });
    expect(banned?.data.session ?? null).toBeNull();
  });
});
