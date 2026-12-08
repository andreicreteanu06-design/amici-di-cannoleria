/**
 * DATABASE end-to-end journey (PostgreSQL 17 + Supabase stub; Supabase Auth is simulated by setting
 * the JWT claims, so this is NOT a hosted Supabase test). One pilot day in the order it happens:
 * the owner configures and approves the program, a customer registers, staff stamp and redeem, the
 * customer rotates their QR code, and the owner sees it all. Each step goes through the same database
 * functions the app calls. The program values are test fixtures, not commercial rules.
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createEmployee, createPhoneUser, freshDb, register, type Db } from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

const call = async <T>(uid: string | null, sql: string, params: unknown[] = []) => (await asUser<{ r: T }>(db, uid, sql, params))[0].r;

describe("pilot journey: owner → customer → staff → owner", () => {
  it("runs end to end through the app's database functions, with every role kept in its lane", async () => {
    const owner = await createEmployee(db, "admin");
    const staff = await createEmployee(db, "staff");

    // 1. The program starts as a draft and gives no stamps until the owner approves it.
    let p = await call<{ updated_at: string; status: string }>(owner.authUid, "select public.admin_save_program('Amici', 3, null, null, null, null, null) as r");
    expect(p.status).toBe("draft");
    const rewardId = await call<string>(owner.authUid, "select public.admin_save_reward(null, 'Recompensă test', null, 2, null, null) as r");

    // 2. A customer verifies their phone (simulated) and registers; they see only their own card.
    const phone = await createPhoneUser(db);
    const registered = await register(db, phone.authUid);
    expect(registered.created).toBe(true);
    const card1 = await call<{ card: { qr_token: string }; balance: number }>(phone.authUid, "select public.get_my_card() as r");
    const firstToken = card1.card.qr_token;
    expect(card1.balance).toBe(0);

    // Draft program: staff can preview the card but cannot stamp it.
    await expect(asUser(db, staff.authUid, "select public.award_stamp($1, $2)", [firstToken, randomUUID()])).rejects.toThrow(/program_not_active/);

    // 3. The owner approves; staff now stamp twice (the second request with the same key is a replay).
    p = await call(owner.authUid, "select public.admin_get_program() as r");
    p = await call(owner.authUid, "select public.admin_set_program_status('approve_and_activate', $1) as r", [p.updated_at]);
    expect(p.status).toBe("active");
    const key = randomUUID();
    await call(staff.authUid, "select public.award_stamp($1, $2) as r", [firstToken, key]);
    const replay = await call<{ duplicate: boolean; balance: number }>(staff.authUid, "select public.award_stamp($1, $2) as r", [firstToken, key]);
    expect(replay).toMatchObject({ duplicate: true, balance: 1 });
    const second = await call<{ balance: number }>(staff.authUid, "select public.award_stamp($1, $2) as r", [firstToken, randomUUID()]);
    expect(second.balance).toBe(2);

    // 4. The customer rotates their QR code: the old one stops working at once, the balance stays.
    await call(phone.authUid, "select public.rotate_card_qr_token($1) as r", [registered.card_id]);
    const card2 = await call<{ card: { qr_token: string }; balance: number }>(phone.authUid, "select public.get_my_card() as r");
    expect(card2.card.qr_token).not.toBe(firstToken);
    expect(card2.balance).toBe(2);
    await expect(asUser(db, staff.authUid, "select public.staff_card_preview($1)", [firstToken])).rejects.toThrow(/card_not_found/);

    // 5. Staff redeem the reward with the new code.
    const redeemed = await call<{ balance: number; redemption_reference: string }>(staff.authUid, "select public.redeem_reward($1, $2, $3) as r", [card2.card.qr_token, rewardId, randomUUID()]);
    expect(redeemed).toMatchObject({ balance: 0, redemption_reference: expect.stringMatching(/^R-/) });

    // 6. The owner sees the customer, the history and the day's figures; nobody sees a QR token.
    const detail = await call<{ card: { balance: number }; transactions: { type: string }[] }>(owner.authUid, "select public.admin_customer_detail($1) as r", [registered.customer_id]);
    expect(detail.card.balance).toBe(0);
    expect(detail.transactions.map((t) => t.type).sort()).toEqual(["earn", "earn", "redemption"]);
    const overview = await call<{ stamps_30d: number; redemptions_30d: number; customers_active_30d: number }>(owner.authUid, "select public.admin_overview() as r");
    expect(overview).toMatchObject({ stamps_30d: 2, redemptions_30d: 1, customers_active_30d: 1 });
    expect(JSON.stringify(detail) + JSON.stringify(overview)).not.toContain(card2.card.qr_token);

    // Roles stay in their lane: the customer cannot stamp or use owner functions, staff cannot use owner functions.
    await expect(asUser(db, phone.authUid, "select public.award_stamp($1, $2)", [card2.card.qr_token, randomUUID()])).rejects.toThrow(/not_authorized/);
    await expect(asUser(db, phone.authUid, "select public.admin_overview()")).rejects.toThrow(/not_authorized/);
    await expect(asUser(db, staff.authUid, "select public.admin_overview()")).rejects.toThrow(/not_authorized/);
    // And staff cannot rotate a customer's code (owner or the customer only).
    await expect(asUser(db, staff.authUid, "select public.rotate_card_qr_token($1)", [registered.card_id])).rejects.toThrow(/not_authorized/);
  });
});
