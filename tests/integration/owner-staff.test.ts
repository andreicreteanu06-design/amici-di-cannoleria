/**
 * REAL integration test of the owner and staff work on a hosted Supabase DEVELOPMENT project:
 * program setup and approval, rewards, QR preview, stamps (concurrent, same key), redemption,
 * disabling staff, linking an employee, customer lookup, analytics and the audit trail, all
 * through real PostgREST calls with real JWTs and the admin_* / ledger functions.
 *
 * Also (Phase 8A): the owner changes a customer's QR code (old code refused, one change a minute) and
 * blocks / unblocks the customer; staff are refused both.
 *
 * Test setup uses the secret key only to create Auth users, employee rows and one customer card
 * (real customers register by phone: customer-otp.test.ts). All test data is labelled "IT <run>" and
 * "it-<run>-…@example.test". Rows referenced by the append-only ledger cannot be deleted, so the last
 * test leaves the program PAUSED and every test account disabled and banned; run it only on a
 * development project.
 * Program values (5 stamps, reward at 1 stamp) are test fixtures, not commercial rules.
 */
import { randomInt, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { bucharestDay } from "@/lib/admin-view";
import { describeHosted, publicClient, secretClient } from "./hosted";

type Program = { status: string; updated_at: string; approved_by: string | null };

async function call<T>(client: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

describeHosted("owner and staff operations", ["SUPABASE_SECRET_KEY"], () => {
  const run = randomUUID().slice(0, 8);
  const created: { authUserId: string; employeeId: string }[] = [];
  let admin: SupabaseClient;
  let owner: SupabaseClient;
  let staff: SupabaseClient;
  let staffId: string;
  let rewardId: string;
  let customerId: string;
  let cardId: string;
  let qrToken: string;
  let phone: string;

  async function employee(role: "admin" | "staff") {
    const email = `it-${run}-${role}-${randomUUID().slice(0, 6)}@example.test`;
    const password = `${randomUUID()}Aa1!`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    const { data: row, error: rowError } = await admin
      .from("employees")
      .insert({ auth_user_id: data.user.id, display_name: `IT ${role} ${run}`, role })
      .select("id")
      .single();
    if (rowError) throw rowError;
    created.push({ authUserId: data.user.id, employeeId: row.id });
    const client = publicClient();
    const signedIn = await client.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
    return { client, employeeId: row.id as string };
  }

  beforeAll(async () => {
    admin = secretClient();
    owner = (await employee("admin")).client;
    ({ client: staff, employeeId: staffId } = await employee("staff"));
    phone = `+407099${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;
    const { data: customer, error } = await admin.from("customers").insert({ full_name: `IT client ${run}`, phone_e164: phone }).select("id").single();
    if (error) throw error;
    customerId = customer.id;
    const { data: card, error: cardError } = await admin.from("loyalty_cards").insert({ customer_id: customerId }).select("id, qr_token").single();
    if (cardError) throw cardError;
    cardId = card.id;
    qrToken = card.qr_token;
  });


  /** Idempotent: program paused, every test account disabled and banned from signing in. */
  async function cleanUp() {
    const p = owner && (await owner.rpc("admin_get_program")).data;
    if (p?.status === "active") await owner.rpc("admin_set_program_status", { p_action: "pause", p_expected_updated_at: p.updated_at });
    for (const e of created) {
      await admin?.from("employees").update({ status: "disabled" }).eq("id", e.employeeId);
      await admin?.auth.admin.updateUserById(e.authUserId, { ban_duration: "876000h" });
    }
  }

  afterAll(cleanUp); // also after a failure part-way

  it("lets the owner set the rules in draft, add a reward, then approve and activate", async () => {
    let p = await call<Program | null>(owner, "admin_get_program");
    if (p?.status === "active") p = await call<Program>(owner, "admin_set_program_status", { p_action: "pause", p_expected_updated_at: p.updated_at });
    if (p?.status === "paused") p = await call<Program>(owner, "admin_set_program_status", { p_action: "to_draft", p_expected_updated_at: p.updated_at });
    p = await call<Program>(owner, "admin_save_program", {
      p_name: "Amici di Cannoleria (test)",
      p_stamp_threshold: 5,
      p_min_receipt_amount: null,
      p_expiry_days: null,
      p_min_minutes: null,
      p_signup_bonus_stamps: null,
      p_expected_updated_at: p?.updated_at ?? null,
    });
    expect(p.status).toBe("draft");
    rewardId = await call<string>(owner, "admin_save_reward", {
      p_reward_id: null,
      p_name: `IT reward ${run}`,
      p_description: null,
      p_required_stamps: 1,
      p_valid_from: null,
      p_valid_until: null,
    });
    p = await call<Program>(owner, "admin_get_program");
    const live = await call<Program>(owner, "admin_set_program_status", { p_action: "approve_and_activate", p_expected_updated_at: p.updated_at });
    expect(live).toMatchObject({ status: "active", approved_by: expect.stringContaining("IT admin") });
  });

  it("keeps staff out of every owner function", async () => {
    for (const fn of ["admin_overview", "admin_get_program", "admin_list_employees"]) {
      expect((await staff.rpc(fn)).error?.message, fn).toMatch(/not_authorized/);
    }
    const disable = await staff.rpc("admin_set_employee_status", { p_employee_id: staffId, p_status: "disabled" });
    expect(disable.error?.message).toMatch(/not_authorized/);
  });

  it("lets staff preview a card by QR without the token being readable", async () => {
    const preview = await call<Record<string, unknown>>(staff, "staff_card_preview", { p_qr_token: qrToken });
    expect(JSON.stringify(preview)).not.toContain(qrToken);
    expect((await staff.from("loyalty_cards").select("qr_token")).error?.message).toMatch(/permission denied/);
  });

  it("gives one stamp for two simultaneous requests with the same key", async () => {
    const key = randomUUID();
    const both = await Promise.all([0, 1].map(() => call<{ transaction_id: string; balance: number; duplicate: boolean }>(staff, "award_stamp", { p_qr_token: qrToken, p_idempotency_key: key })));
    expect(both[0].transaction_id).toBe(both[1].transaction_id);
    expect(both.map((r) => r.duplicate).sort()).toEqual([false, true]);
    expect(Math.max(...both.map((r) => r.balance))).toBe(1);
  });

  it("redeems the reward and records the redemption", async () => {
    const r = await call<{ redemption_reference: string; balance: number }>(staff, "redeem_reward", {
      p_qr_token: qrToken,
      p_reward_id: rewardId,
      p_idempotency_key: randomUUID(),
    });
    expect(r.redemption_reference).toMatch(/^R-/);
    expect(r.balance).toBe(0);
    const log = await call<{ reward: string }[]>(owner, "admin_list_redemptions", { p_limit: 20 });
    expect(log.some((x) => x.reward === `IT reward ${run}`)).toBe(true);
  });

  it("refuses a disabled employee on the next call and accepts them again when re-enabled", async () => {
    await call(owner, "admin_set_employee_status", { p_employee_id: staffId, p_status: "disabled" });
    const refused = await staff.rpc("award_stamp", { p_qr_token: qrToken, p_idempotency_key: randomUUID() });
    expect(refused.error?.message).toMatch(/not_authorized/);
    await call(owner, "admin_set_employee_status", { p_employee_id: staffId, p_status: "active" });
    const again = await call<{ balance: number }>(staff, "award_stamp", { p_qr_token: qrToken, p_idempotency_key: randomUUID() });
    expect(again.balance).toBe(1);
  });

  it("links an email account to a staff role and refuses unknown or already linked accounts", async () => {
    const email = `it-${run}-new@example.test`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: `${randomUUID()}Aa1!`, email_confirm: true });
    if (error) throw error;
    const employeeId = await call<string>(owner, "admin_provision_employee", { p_email: email, p_display_name: `IT new ${run}`, p_role: "staff" });
    created.push({ authUserId: data.user.id, employeeId });
    expect((await owner.rpc("admin_provision_employee", { p_email: email, p_display_name: "x", p_role: "staff" })).error?.message).toMatch(/already_employee/);
    expect((await owner.rpc("admin_provision_employee", { p_email: `nobody-${run}@example.test`, p_display_name: "x", p_role: "staff" })).error?.message).toMatch(
      /auth_user_not_found/,
    );
  });

  it("finds the customer by phone and shows balance and history without the QR token", async () => {
    const list = await call<{ rows: { id: string }[] }>(owner, "admin_list_customers", { p_search: phone.slice(-6), p_status: null, p_limit: 25, p_offset: 0 });
    expect(list.rows.map((r) => r.id)).toContain(customerId);
    const detail = await call<{ card: { balance: number }; transactions: unknown[] }>(owner, "admin_customer_detail", { p_customer_id: customerId });
    expect(detail.card.balance).toBe(1);
    expect(detail.transactions.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(list) + JSON.stringify(detail)).not.toContain(qrToken);
  });

  it("counts today's stamps and redemptions in Bucharest days", async () => {
    const today = bucharestDay(new Date());
    const a = await call<{ totals: { stamps: number; redemptions: number }; days: { day: string }[] }>(owner, "admin_analytics", { p_from: today, p_to: today });
    expect(a.days.map((d) => d.day)).toEqual([today]);
    expect(a.totals.stamps).toBeGreaterThanOrEqual(2);
    expect(a.totals.redemptions).toBeGreaterThanOrEqual(1);
  });

  it("leaves an audit trail the owner can read and staff cannot", async () => {
    const { data, error } = await owner.from("audit_logs").select("action, target_id").in("action", ["program.approved", "customer.viewed"]).order("created_at", { ascending: false }).limit(50);
    expect(error).toBeNull();
    expect(data!.some((r) => r.action === "customer.viewed" && r.target_id === customerId)).toBe(true);
    expect(data!.some((r) => r.action === "program.approved")).toBe(true);
    expect((await staff.from("audit_logs").select("id")).data).toEqual([]);
  });

  it("lets the owner change the customer's QR code once a minute; the old code stops working at once", async () => {
    expect((await staff.rpc("rotate_card_qr_token", { p_card_id: cardId })).error?.message).toMatch(/not_authorized/);
    await call(owner, "rotate_card_qr_token", { p_card_id: cardId });
    expect((await staff.rpc("staff_card_preview", { p_qr_token: qrToken })).error?.message).toMatch(/card_not_found/);
    expect((await owner.rpc("rotate_card_qr_token", { p_card_id: cardId })).error?.message).toMatch(/rotation_too_soon/);
    const { data } = await admin.from("loyalty_cards").select("qr_token").eq("id", cardId).single();
    expect(data!.qr_token).not.toBe(qrToken);
    qrToken = data!.qr_token;
    await call(staff, "staff_card_preview", { p_qr_token: qrToken });
  });

  it("blocks and unblocks the customer: owner only, a reason to block, no stamps while blocked, balance kept", async () => {
    expect((await staff.rpc("admin_set_customer_status", { p_customer_id: customerId, p_status: "blocked", p_reason: "test" })).error?.message).toMatch(/not_authorized/);
    expect((await owner.rpc("admin_set_customer_status", { p_customer_id: customerId, p_status: "blocked", p_reason: " " })).error?.message).toMatch(/invalid_status_change/);
    const before = await call<{ card: { balance: number } }>(owner, "admin_customer_detail", { p_customer_id: customerId });

    await call(owner, "admin_set_customer_status", { p_customer_id: customerId, p_status: "blocked", p_reason: `IT ${run}` });
    expect((await staff.rpc("award_stamp", { p_qr_token: qrToken, p_idempotency_key: randomUUID() })).error?.message).toMatch(/customer_not_active/);
    expect((await staff.rpc("staff_card_preview", { p_qr_token: qrToken })).error?.message).toMatch(/customer_not_active/);
    const blocked = await call<{ customer: { status: string }; card: { balance: number } }>(owner, "admin_customer_detail", { p_customer_id: customerId });
    expect(blocked).toMatchObject({ customer: { status: "blocked" }, card: { balance: before.card.balance } });

    await call(owner, "admin_set_customer_status", { p_customer_id: customerId, p_status: "active", p_reason: null });
    const again = await call<{ balance: number }>(staff, "award_stamp", { p_qr_token: qrToken, p_idempotency_key: randomUUID() });
    expect(again.balance).toBe(before.card.balance + 1);

    const events = await call<{ action: string; by: string; reason: string | null }[]>(owner, "admin_customer_events", { p_customer_id: customerId });
    expect(events.map((e) => e.action)).toEqual(["customer.unblocked", "customer.blocked", "card.qr_rotated"]);
    expect(events[1]).toMatchObject({ by: expect.stringContaining("IT admin"), reason: `IT ${run}` });
    expect(JSON.stringify(events)).not.toContain(qrToken);
    expect((await staff.rpc("admin_customer_events", { p_customer_id: customerId })).error?.message).toMatch(/not_authorized/);
  });

  it("cleans up: program paused, test accounts disabled and unable to sign in", async () => {
    await cleanUp();
    const { data: emps } = await admin.from("employees").select("status").in("id", created.map((e) => e.employeeId));
    expect(emps!.every((e) => e.status === "disabled")).toBe(true);
    const { data: program } = await admin.from("loyalty_programs").select("status").neq("status", "draft");
    expect(program!.every((p) => p.status === "paused")).toBe(true);
    const { data: users } = await admin.auth.admin.getUserById(created[0].authUserId);
    expect(users.user?.banned_until).toBeTruthy();
  });
});
