/**
 * REAL integration tests: Supabase phone OTP, the Before User Created hook, and
 * customer RLS on a Supabase DEVELOPMENT project. Needs SUPABASE_INTEGRATION=1, the variables from
 * .env.example, SUPABASE_SECRET_KEY, and two Supabase "test phone numbers" with fixed codes
 * (SUPABASE_TEST_PHONE/_OTP and SUPABASE_TEST_PHONE_2/_OTP_2; Authentication > Providers > Phone >
 * Test phone numbers), so no SMS is sent. The calls are the ones the browser makes (lib/phone-otp.ts).
 *
 * The customer created for the test phone stays in the dev project (consents are
 * append-only); later runs reuse it, since register_customer is idempotent.
 */
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { describeHosted, env } from "./hosted";
import { CONSENT_VERSIONS } from "@/lib/registration";

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

async function signInWithPhone(phone: string, otp: string): Promise<SupabaseClient> {
  const client = createClient(url!, key!, noSession);
  const sent = await client.auth.signInWithOtp({ phone, options: { shouldCreateUser: true } });
  if (sent.error) throw sent.error;
  const verified = await client.auth.verifyOtp({ phone, token: otp, type: "sms" });
  if (verified.error) throw verified.error;
  return client;
}

async function registerCustomer(client: SupabaseClient) {
  const { data, error } = await client.rpc("register_customer", {
    p_full_name: "Integration Test",
    p_email: null,
    p_accept_terms: true,
    p_terms_version: CONSENT_VERSIONS.program_terms,
    p_privacy_version: CONSENT_VERSIONS.privacy_notice,
    p_marketing: false,
    p_marketing_version: CONSENT_VERSIONS.marketing,
  });
  if (error) throw error;
  return data as { customer_id: string; card_id: string; created: boolean };
}

async function myCard(client: SupabaseClient) {
  const { data, error } = await client.rpc("get_my_card");
  if (error) throw error;
  return data as { card: { id: string; qr_token: string } | null; balance: number; transactions: Record<string, unknown>[] };
}

describeHosted("customer phone OTP and RLS", ["SUPABASE_SECRET_KEY", "SUPABASE_TEST_PHONE", "SUPABASE_TEST_OTP", "SUPABASE_TEST_PHONE_2", "SUPABASE_TEST_OTP_2"], () => {
  it("rejects a wrong code and gives no session", async () => {
    const client = createClient(url!, key!, noSession);
    await client.auth.signInWithOtp({ phone: env.SUPABASE_TEST_PHONE!, options: { shouldCreateUser: true } });
    const wrong = env.SUPABASE_TEST_OTP === "000000" ? "111111" : "000000";
    const { data, error } = await client.auth.verifyOtp({ phone: env.SUPABASE_TEST_PHONE!, token: wrong, type: "sms" });
    expect(error).not.toBeNull();
    expect(data.session).toBeNull();
  });

  it("verifies the phone, registers idempotently and shows only the customer's own card", async () => {
    const client = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    const { data: user } = await client.auth.getUser();
    expect(user.user?.phone_confirmed_at).toBeTruthy();

    const first = await registerCustomer(client);
    const again = await registerCustomer(client);
    expect(again).toMatchObject({ customer_id: first.customer_id, card_id: first.card_id, created: false });

    const mine = await myCard(client);
    expect(mine.card?.id).toBe(first.card_id);
    expect(mine.card?.qr_token).toMatch(/^[0-9a-f]{64}$/);
    for (const tx of mine.transactions) expect(Object.keys(tx).sort()).toEqual(["created_at", "delta", "id", "type"]);
    // The token column is not readable through the Data API, not even for the own card.
    expect((await client.from("loyalty_cards").select("qr_token")).error?.message).toMatch(/permission denied/);
    const { data: customers } = await client.from("customers").select("id");
    expect(customers).toEqual([{ id: first.customer_id }]);
  });

  it("refuses stamps, redemptions and direct ledger writes from a customer", async () => {
    const client = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    const { card_id } = await registerCustomer(client);
    const card = (await myCard(client)).card;
    const award = await client.rpc("award_stamp", { p_qr_token: card!.qr_token, p_idempotency_key: randomUUID() });
    expect(award.error?.message).toMatch(/not_authorized/);
    const redeem = await client.rpc("redeem_reward", { p_qr_token: card!.qr_token, p_reward_id: randomUUID(), p_idempotency_key: randomUUID() });
    expect(redeem.error?.message).toMatch(/not_authorized/);
    const write = await client.from("stamp_transactions").insert({ card_id, program_id: randomUUID(), type: "earn", delta: 5 });
    expect(write.error?.message).toMatch(/permission denied/);
  });

  it("records marketing consent and its withdrawal", async () => {
    const client = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    await registerCustomer(client);
    const version = CONSENT_VERSIONS.marketing;
    expect((await client.rpc("set_marketing_consent", { p_granted: true, p_text_version: "v999" })).error?.message).toMatch(
      /consent_version_mismatch/,
    );
    expect((await client.rpc("set_marketing_consent", { p_granted: true, p_text_version: version })).error).toBeNull();
    expect((await client.rpc("set_marketing_consent", { p_granted: false, p_text_version: version })).error).toBeNull();
    const { data } = await client.from("consents").select("status").eq("purpose", "marketing").order("created_at", { ascending: false }).limit(1);
    expect(data).toEqual([{ status: "revoked" }]);
  });

  it("rejects email and anonymous self-sign-up (Before User Created hook enabled)", async () => {
    const client = createClient(url!, key!, noSession);
    const { error } = await client.auth.signUp({ email: `it-${randomUUID()}@example.test`, password: `${randomUUID()}Aa1!` });
    expect(error).not.toBeNull();
    expect((await client.auth.signInAnonymously()).error).not.toBeNull();
  });

  // Staff accounts are created with the Admin API, which Supabase Auth does not run the hook for.
  it("still lets the Admin API create a staff email account (hook not called there)", async () => {
    const admin = createClient(url!, env.SUPABASE_SECRET_KEY!, noSession);
    const { data, error } = await admin.auth.admin.createUser({
      email: `it-staff-${randomUUID()}@example.test`,
      password: `${randomUUID()}Aa1!`,
      email_confirm: true,
    });
    expect(error).toBeNull();
    await admin.auth.admin.deleteUser(data.user!.id); // never linked to an employees row
  });

  it("keeps two customers' cards and ledgers apart", async () => {
    const a = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    const b = await signInWithPhone(env.SUPABASE_TEST_PHONE_2!, env.SUPABASE_TEST_OTP_2!);
    const regA = await registerCustomer(a);
    const regB = await registerCustomer(b);
    expect((await a.from("loyalty_cards").select("id").eq("id", regB.card_id)).data).toEqual([]);
    expect((await b.from("stamp_transactions").select("id").eq("card_id", regA.card_id)).data).toEqual([]);
    expect((await a.from("customers").select("id").eq("id", regB.customer_id)).data).toEqual([]);
  });

  it("keeps a customer out of every staff and owner function", async () => {
    const client = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    const { customer_id } = await registerCustomer(client);
    for (const [fn, args] of [
      ["staff_card_preview", { p_qr_token: "0".repeat(64) }],
      ["staff_find_customer", { p_phone: env.SUPABASE_TEST_PHONE_2 }],
      ["staff_recent_operations", { p_limit: 5 }],
      ["admin_overview", {}],
      ["admin_set_customer_status", { p_customer_id: customer_id, p_status: "blocked", p_reason: "test" }],
    ] as const) {
      expect((await client.rpc(fn, args)).error?.message, fn).toMatch(/not_authorized/);
    }
    expect((await client.rpc("my_customer_status")).data).toBe("active");
  });

  it("lets a customer change only their own QR code", async () => {
    const a = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    const b = await signInWithPhone(env.SUPABASE_TEST_PHONE_2!, env.SUPABASE_TEST_OTP_2!);
    const regA = await registerCustomer(a);
    const regB = await registerCustomer(b);
    expect((await a.rpc("rotate_card_qr_token", { p_card_id: regB.card_id })).error?.message).toMatch(/not_authorized/);

    const before = (await myCard(a)).card!.qr_token;
    const own = await a.rpc("rotate_card_qr_token", { p_card_id: regA.card_id });
    // The same test customer is reused across runs: a run less than a minute ago leaves the repeat guard on.
    if (own.error) {
      expect(own.error.message).toMatch(/rotation_too_soon/);
    } else {
      expect((await myCard(a)).card!.qr_token).not.toBe(before);
      expect((await a.rpc("rotate_card_qr_token", { p_card_id: regA.card_id })).error?.message).toMatch(/rotation_too_soon/);
    }
  });

  it("ends the session on sign-out", async () => {
    const client = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    expect((await client.auth.signOut()).error).toBeNull();
    expect((await client.rpc("get_my_card")).error?.message).toMatch(/permission denied/);
  });
});
