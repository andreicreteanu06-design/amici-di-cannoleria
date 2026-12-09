import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  asUser,
  award,
  balance,
  count,
  createActiveProgram,
  createCard,
  createEmployee,
  freshDb,
  insertTx,
  openTx,
  stateAfter,
  type Db,
} from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

describe("award_stamp", () => {
  it("refuses when no program is active", async () => {
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db);
    await expect(award(db, staff.authUid, qrToken)).rejects.toThrow(/program_not_active/);
  });

  it("refuses a signed-in user who is not an employee", async () => {
    await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    await expect(award(db, randomUUID(), qrToken)).rejects.toThrow(/not_authorized/);
  });

  it("refuses a disabled employee", async () => {
    await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db, "staff", "disabled");
    await expect(award(db, staff.authUid, qrToken)).rejects.toThrow(/not_authorized/);
  });

  it("adds one stamp, records who gave it, and writes an audit entry", async () => {
    await createActiveProgram(db);
    const { qrToken, cardId } = await createCard(db);
    const staff = await createEmployee(db);
    const result = await award(db, staff.authUid, qrToken, { visit: "BON-1" });
    expect(result).toMatchObject({ stamps_awarded: 1, balance: 1, duplicate: false });
    expect(await balance(db, cardId)).toBe(1);
    const { rows } = await db.pool.query("select * from public.stamp_transactions where id = $1", [result.transaction_id]);
    expect(rows[0]).toMatchObject({ type: "earn", delta: 1, employee_id: staff.employeeId, visit_reference: "BON-1" });
    expect(
      await count(db, "select 1 from public.audit_logs where action = 'stamp.award' and target_id = $1", [result.transaction_id]),
    ).toBe(1);
  });

  it("returns the original result when retried with the same idempotency key", async () => {
    await createActiveProgram(db);
    const { qrToken, cardId } = await createCard(db);
    const staff = await createEmployee(db);
    const key = randomUUID();
    const first = await award(db, staff.authUid, qrToken, { key });
    const retry = await award(db, staff.authUid, qrToken, { key });
    expect(retry).toMatchObject({ transaction_id: first.transaction_id, duplicate: true, balance: 1 });
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [cardId])).toBe(1);
  });

  it("rejects an idempotency key already used for a different card", async () => {
    await createActiveProgram(db);
    const a = await createCard(db);
    const b = await createCard(db);
    const staff = await createEmployee(db);
    const key = randomUUID();
    await award(db, staff.authUid, a.qrToken, { key });
    await expect(award(db, staff.authUid, b.qrToken, { key })).rejects.toThrow(/idempotency_key_reused/);
  });

  it("awards exactly once when the same request arrives while the first is still running", async () => {
    await createActiveProgram(db);
    const { qrToken, cardId } = await createCard(db);
    const staff = await createEmployee(db);
    const key = randomUUID();

    const first = await openTx(db, staff.authUid);
    await first.query("select public.award_stamp($1, $2, null, null)", [qrToken, key]);
    const second = award(db, staff.authUid, qrToken, { key });
    expect(await stateAfter(second, 300)).toBe("pending"); // waits for the card lock
    await first.commit();

    await expect(second).resolves.toMatchObject({ duplicate: true, balance: 1 });
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [cardId])).toBe(1);
  });

  it("rejects a second stamp for the same visit reference", async () => {
    await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db);
    await award(db, staff.authUid, qrToken, { visit: "BON-7" });
    await expect(award(db, staff.authUid, qrToken, { visit: "BON-7" })).rejects.toThrow(/duplicate_visit/);
  });

  it("does not require a receipt amount when no minimum is configured", async () => {
    await createActiveProgram(db, { min_receipt_amount: null });
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db);
    await expect(award(db, staff.authUid, qrToken)).resolves.toMatchObject({ stamps_awarded: 1 });
  });

  it("enforces the configured minimum receipt amount", async () => {
    await createActiveProgram(db, { min_receipt_amount: 30 });
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db);
    await expect(award(db, staff.authUid, qrToken)).rejects.toThrow(/receipt_below_minimum/);
    await expect(award(db, staff.authUid, qrToken, { receipt: 29.99 })).rejects.toThrow(/receipt_below_minimum/);
    await expect(award(db, staff.authUid, qrToken, { receipt: 30 })).resolves.toMatchObject({ stamps_awarded: 1 });
  });

  it("enforces the configured minimum time between stamps", async () => {
    await createActiveProgram(db, { min_minutes_between_stamps: 60 });
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db);
    await award(db, staff.authUid, qrToken);
    await expect(award(db, staff.authUid, qrToken)).rejects.toThrow(/stamp_too_soon/);
  });

  it("gives double stamps inside the configured schedule", async () => {
    const allWeek = Array.from({ length: 7 }, (_, dow) => ({ dow, start: "00:00", end: "24:00" }));
    await createActiveProgram(db, { double_stamp_schedule: allWeek });
    const { qrToken, cardId } = await createCard(db);
    const staff = await createEmployee(db);
    await expect(award(db, staff.authUid, qrToken)).resolves.toMatchObject({ stamps_awarded: 2, balance: 2 });
    expect(await balance(db, cardId)).toBe(2);
  });

  it("gives a single stamp outside the schedule", async () => {
    await createActiveProgram(db, { double_stamp_schedule: [] });
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db);
    await expect(award(db, staff.authUid, qrToken)).resolves.toMatchObject({ stamps_awarded: 1 });
  });

  it("rejects an unknown QR token", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    await expect(award(db, staff.authUid, "f".repeat(64))).rejects.toThrow(/card_not_found/);
  });

  it("rejects a blocked card and a blocked customer", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const blockedCard = await createCard(db, "blocked");
    await expect(award(db, staff.authUid, blockedCard.qrToken)).rejects.toThrow(/card_not_active/);
    const blockedCustomer = await createCard(db, "active", "blocked");
    await expect(award(db, staff.authUid, blockedCustomer.qrToken)).rejects.toThrow(/customer_not_active/);
  });
});

describe("stamp expiry after inactivity", () => {
  it("never expires stamps when no expiry is configured", async () => {
    const { programId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: null });
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2, daysAgo(400));
    expect(await balance(db, cardId)).toBe(2);
  });

  it("shows a zero balance after the configured inactivity period", async () => {
    const { programId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 90 });
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2, daysAgo(91));
    expect(await balance(db, cardId)).toBe(0);
  });

  it("keeps stamps while the customer is still within the period", async () => {
    const { programId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 90 });
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2, daysAgo(89));
    expect(await balance(db, cardId)).toBe(2);
  });

  it("records the expiry in the ledger before the next stamp", async () => {
    const { programId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 90 });
    const { cardId, qrToken } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2, daysAgo(91));
    const staff = await createEmployee(db);
    await expect(award(db, staff.authUid, qrToken)).resolves.toMatchObject({ balance: 1 });
    const { rows } = await db.pool.query(
      "select type, delta from public.stamp_transactions where card_id = $1 order by created_at",
      [cardId],
    );
    expect(rows).toEqual([
      { type: "earn", delta: 2 },
      { type: "expiry", delta: -2 },
      { type: "earn", delta: 1 },
    ]);
  });
});

describe("calculate_stamp_balance", () => {
  it("sums every ledger entry, including reversals and redemptions", async () => {
    const { programId } = await createActiveProgram(db);
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 1);
    await insertTx(db, cardId, programId, "earn", 2);
    await insertTx(db, cardId, programId, "redemption", -2);
    expect(await balance(db, cardId)).toBe(1);
  });

  // Since migration 1200 staff get balances only through the staff functions (staff.test.ts), so a
  // direct call sees no ledger rows, like a stranger's; the owner still reads it directly.
  it("is readable by the owner but hides balances from staff and strangers", async () => {
    const { programId, owner } = await createActiveProgram(db);
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 3);
    const staff = await createEmployee(db);
    const sql = "select public.calculate_stamp_balance($1) as b";
    expect((await asUser<{ b: number }>(db, owner.authUid, sql, [cardId]))[0].b).toBe(3);
    expect((await asUser<{ b: number }>(db, staff.authUid, sql, [cardId]))[0].b).toBe(0);
    expect((await asUser<{ b: number }>(db, randomUUID(), sql, [cardId]))[0].b).toBe(0);
  });
});
