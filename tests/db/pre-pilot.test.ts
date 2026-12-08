/**
 * DATABASE tests (PostgreSQL 17 + Supabase stub) for Phase 8A (migration 1000): QR rotation by the
 * customer or the owner with a repeat guard, owner-only block/unblock with history, and the
 * customer's own status. Supabase Auth is simulated through JWT claims.
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, award, count, createActiveProgram, createEmployee, createRegisteredCustomer, freshDb, openTx, redeem, type Db } from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

const rotate = (uid: string, cardId: string) => asUser(db, uid, "select public.rotate_card_qr_token($1)", [cardId]);
const setStatus = (uid: string, customerId: string, status: string, reason: string | null = "test") =>
  asUser(db, uid, "select public.admin_set_customer_status($1, $2, $3) as r", [customerId, status, reason]);
const token = async (cardId: string) => (await db.pool.query("select qr_token from public.loyalty_cards where id = $1", [cardId])).rows[0].qr_token as string;

/** Lets the next rotation through by moving the last rotation out of the repeat window. */
async function ageRotations(cardId: string) {
  await db.pool.query("alter table public.audit_logs disable trigger audit_logs_append_only");
  await db.pool.query("update public.audit_logs set created_at = now() - interval '2 minutes' where target_id = $1 and action = 'card.qr_rotated'", [cardId]);
  await db.pool.query("alter table public.audit_logs enable trigger audit_logs_append_only");
}

describe("QR rotation", () => {
  it("lets the customer rotate only their own card, the owner any card, and nobody else", async () => {
    const { owner } = await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db);
    await expect(rotate(a.authUid, b.cardId)).rejects.toThrow(/not_authorized/);
    await expect(rotate(staff.authUid, a.cardId)).rejects.toThrow(/not_authorized/);
    await expect(rotate(a.authUid, a.cardId)).resolves.toBeTruthy();
    await expect(rotate(owner.authUid, b.cardId)).resolves.toBeTruthy();
  });

  it("refuses the old code at once and keeps the balance", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const c = await createRegisteredCustomer(db);
    await award(db, staff.authUid, c.qrToken);
    await rotate(c.authUid, c.cardId);
    await expect(award(db, staff.authUid, c.qrToken)).rejects.toThrow(/card_not_found/);
    await expect(asUser(db, staff.authUid, "select public.staff_card_preview($1)", [c.qrToken])).rejects.toThrow(/card_not_found/);
    expect((await award(db, staff.authUid, await token(c.cardId))).balance).toBe(2);
  });

  it("refuses a repeat inside the window, also when two requests arrive together, and allows it after", async () => {
    await createActiveProgram(db);
    const c = await createRegisteredCustomer(db);
    const first = await openTx(db, c.authUid);
    await first.query("select public.rotate_card_qr_token($1)", [c.cardId]);
    const second = rotate(c.authUid, c.cardId); // waits for the card lock
    await first.commit();
    await expect(second).rejects.toThrow(/rotation_too_soon/);
    await expect(rotate(c.authUid, c.cardId)).rejects.toThrow(/rotation_too_soon/);
    await ageRotations(c.cardId);
    await expect(rotate(c.authUid, c.cardId)).resolves.toBeTruthy();
  });

  it("audits who rotated, never the token", async () => {
    const { owner } = await createActiveProgram(db);
    const c = await createRegisteredCustomer(db);
    await rotate(c.authUid, c.cardId);
    await ageRotations(c.cardId);
    await rotate(owner.authUid, c.cardId);
    const { rows } = await db.pool.query("select metadata from public.audit_logs where action = 'card.qr_rotated' order by created_at");
    expect(rows.map((r) => r.metadata.by)).toEqual(["customer", "owner"]);
    expect(JSON.stringify(rows)).not.toContain(c.qrToken);
    expect(JSON.stringify(rows)).not.toContain(await token(c.cardId));
  });
});

describe("blocking a customer", () => {
  it("is owner-only, needs a reason, and keeps the ledger and balance", async () => {
    const { owner, rewardId } = await createActiveProgram(db, { required_stamps: 1 });
    const staff = await createEmployee(db, "staff");
    const c = await createRegisteredCustomer(db);
    await award(db, staff.authUid, c.qrToken);

    await expect(setStatus(staff.authUid, c.customerId, "blocked")).rejects.toThrow(/not_authorized/);
    await expect(setStatus(c.authUid, c.customerId, "blocked")).rejects.toThrow(/not_authorized/);
    await expect(setStatus(owner.authUid, c.customerId, "blocked", " ")).rejects.toThrow(/invalid_status_change/);
    await expect(setStatus(owner.authUid, c.customerId, "deleted")).rejects.toThrow(/invalid_status_change/);
    await setStatus(owner.authUid, c.customerId, "blocked", "card folosit de altcineva");
    await expect(setStatus(owner.authUid, c.customerId, "blocked")).rejects.toThrow(/status_unchanged/);

    // No loyalty operation for a blocked customer, by QR, by phone, or from their own session.
    await expect(award(db, staff.authUid, c.qrToken)).rejects.toThrow(/customer_not_active/);
    await expect(redeem(db, staff.authUid, c.qrToken, rewardId)).rejects.toThrow(/customer_not_active/);
    await expect(asUser(db, staff.authUid, "select public.staff_card_preview($1)", [c.qrToken])).rejects.toThrow(/customer_not_active/);
    await expect(asUser(db, c.authUid, "select public.rotate_card_qr_token($1)", [c.cardId])).rejects.toThrow(/not_authorized/);
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [c.cardId])).toBe(1);

    // Unblocking restores everything, with the same balance.
    await setStatus(owner.authUid, c.customerId, "active", null);
    expect((await award(db, staff.authUid, c.qrToken)).balance).toBe(2);
  });

  it("cannot touch an anonymized customer", async () => {
    const { owner } = await createActiveProgram(db);
    const c = await createRegisteredCustomer(db);
    await db.pool.query("update public.customers set status = 'anonymized' where id = $1", [c.customerId]);
    await expect(setStatus(owner.authUid, c.customerId, "active", null)).rejects.toThrow(/invalid_status_change/);
  });
});

describe("customer history for the owner", () => {
  it("lists blocks, unblocks and rotations with who did them and the reason, without tokens; owner only", async () => {
    const { owner } = await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const c = await createRegisteredCustomer(db);
    await rotate(c.authUid, c.cardId);
    await setStatus(owner.authUid, c.customerId, "blocked", "card pierdut");
    await setStatus(owner.authUid, c.customerId, "active", null);
    await asUser(db, owner.authUid, "select public.admin_customer_detail($1)", [c.customerId]); // views are not history

    const events = (await asUser<{ r: { action: string; by: string; reason: string | null }[] }>(db, owner.authUid, "select public.admin_customer_events($1) as r", [c.customerId]))[0].r;
    expect(events.map((e) => [e.action, e.by, e.reason])).toEqual([
      ["customer.unblocked", "Test admin", null],
      ["customer.blocked", "Test admin", "card pierdut"],
      ["card.qr_rotated", "Clientul", null],
    ]);
    expect(JSON.stringify(events)).not.toContain(await token(c.cardId));
    await expect(asUser(db, staff.authUid, "select public.admin_customer_events($1)", [c.customerId])).rejects.toThrow(/not_authorized/);
  });
});

describe("the customer's own status", () => {
  it("tells a signed-in customer only their own status, so a blocked customer gets a clear message", async () => {
    const { owner } = await createActiveProgram(db);
    const c = await createRegisteredCustomer(db);
    const status = async (uid: string) => (await asUser<{ r: string | null }>(db, uid, "select public.my_customer_status() as r"))[0].r;
    expect(await status(c.authUid)).toBe("active");
    await setStatus(owner.authUid, c.customerId, "blocked", "test");
    expect(await status(c.authUid)).toBe("blocked");
    expect(await status(owner.authUid)).toBeNull();
    expect(await status(randomUUID())).toBeNull();
  });
});
