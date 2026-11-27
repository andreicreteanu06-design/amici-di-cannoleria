/**
 * REAL integration tests: Supabase phone OTP, the Before User Created hook, and
 * customer RLS on a Supabase DEVELOPMENT project. Skipped unless:
 *   SUPABASE_INTEGRATION=1, the variables from .env.example, and
 *   SUPABASE_TEST_PHONE + SUPABASE_TEST_OTP: a Supabase "test phone number" with a fixed
 *   code (Authentication > Providers > Phone > Test phone numbers), so no SMS is sent.
 * Optional second customer for the isolation test: SUPABASE_TEST_PHONE_2 + SUPABASE_TEST_OTP_2.
 *
 * The customer created for the test phone stays in the dev project (consents are
 * append-only); later runs reuse it, since register_customer is idempotent.
 */
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

try {
  process.loadEnvFile(".env.local");
} catch {
  // no .env.local: rely on the shell environment
}

const env = process.env;
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const configured = env.SUPABASE_INTEGRATION === "1" && Boolean(url && key && env.SUPABASE_TEST_PHONE && env.SUPABASE_TEST_OTP);
const secondCustomer = configured && Boolean(env.SUPABASE_TEST_PHONE_2 && env.SUPABASE_TEST_OTP_2);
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
    p_terms_version: "integration-test",
    p_privacy_version: "integration-test",
    p_marketing: false,
    p_marketing_version: "integration-test",
  });
  if (error) throw error;
  return data as { customer_id: string; card_id: string; created: boolean };
}

describe.skipIf(!configured)("customer phone OTP + RLS [real integration]", () => {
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

    const { data: cards } = await client.from("loyalty_cards").select("id, qr_token");
    expect(cards).toHaveLength(1);
    expect(cards![0].qr_token).toMatch(/^[0-9a-f]{64}$/);
    const { data: customers } = await client.from("customers").select("id");
    expect(customers).toEqual([{ id: first.customer_id }]);
  });

  it("refuses stamps, redemptions and direct ledger writes from a customer", async () => {
    const client = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    const { card_id } = await registerCustomer(client);
    const { data: card } = await client.from("loyalty_cards").select("qr_token").eq("id", card_id).single();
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
    expect((await client.rpc("set_marketing_consent", { p_granted: true, p_text_version: "integration-test" })).error).toBeNull();
    expect((await client.rpc("set_marketing_consent", { p_granted: false, p_text_version: "integration-test" })).error).toBeNull();
    const { data } = await client.from("consents").select("status").eq("purpose", "marketing").order("created_at", { ascending: false }).limit(1);
    expect(data).toEqual([{ status: "revoked" }]);
  });

  it("rejects email self-sign-up (Before User Created hook enabled)", async () => {
    const client = createClient(url!, key!, noSession);
    const { error } = await client.auth.signUp({ email: `it-${randomUUID()}@example.test`, password: `${randomUUID()}Aa1!` });
    expect(error).not.toBeNull();
  });

  it.skipIf(!secondCustomer)("keeps two customers' cards and ledgers apart", async () => {
    const a = await signInWithPhone(env.SUPABASE_TEST_PHONE!, env.SUPABASE_TEST_OTP!);
    const b = await signInWithPhone(env.SUPABASE_TEST_PHONE_2!, env.SUPABASE_TEST_OTP_2!);
    const regA = await registerCustomer(a);
    const regB = await registerCustomer(b);
    expect((await a.from("loyalty_cards").select("id").eq("id", regB.card_id)).data).toEqual([]);
    expect((await b.from("stamp_transactions").select("id").eq("card_id", regA.card_id)).data).toEqual([]);
    expect((await a.from("customers").select("id").eq("id", regB.customer_id)).data).toEqual([]);
  });
});
