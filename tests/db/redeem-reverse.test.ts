import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  award,
  balance,
  count,
  createActiveProgram,
  createCard,
  createEmployee,
  createReward,
  freshDb,
  insertTx,
  openTx,
  redeem,
  stateAfter,
  reverse,
  type Db,
} from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

describe("redeem_reward", () => {
  it("refuses when the card has too few stamps and records nothing", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { required_stamps: 3 });
    const { cardId, qrToken } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2);
    const staff = await createEmployee(db);
    await expect(redeem(db, staff.authUid, qrToken, rewardId)).rejects.toThrow(/insufficient_stamps/);
    expect(await count(db, "select 1 from public.reward_redemptions")).toBe(0);
    expect(await balance(db, cardId)).toBe(2);
  });

  it("deducts the reward's stamps and records a redemption with a unique reference", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { required_stamps: 3 });
    const { cardId, qrToken } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 4);
    const staff = await createEmployee(db);
    const result = await redeem(db, staff.authUid, qrToken, rewardId);
    expect(result).toMatchObject({ balance: 1, duplicate: false });
    expect(result.redemption_reference).toMatch(/^R-[0-9A-F]{10}$/);
    const { rows } = await db.pool.query(
      `select r.employee_id, r.card_id, t.type, t.delta
         from public.reward_redemptions r join public.stamp_transactions t on t.id = r.stamp_transaction_id
        where r.id = $1`,
      [result.redemption_id],
    );
    expect(rows[0]).toEqual({ employee_id: staff.employeeId, card_id: cardId, type: "redemption", delta: -3 });
    expect(await count(db, "select 1 from public.audit_logs where action = 'reward.redeem'")).toBe(1);
  });

  it("returns the original redemption when retried with the same key", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { required_stamps: 3 });
    const { cardId, qrToken } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 6);
    const staff = await createEmployee(db);
    const key = randomUUID();
    const first = await redeem(db, staff.authUid, qrToken, rewardId, key);
    const retry = await redeem(db, staff.authUid, qrToken, rewardId, key);
    expect(retry).toMatchObject({ redemption_id: first.redemption_id, duplicate: true, balance: 3 });
    expect(await count(db, "select 1 from public.reward_redemptions")).toBe(1);
  });

  it("does not let a second redemption spend stamps while the first is still running", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { required_stamps: 3 });
    const { cardId, qrToken } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 3);
    const staff = await createEmployee(db);

    const first = await openTx(db, staff.authUid);
    await first.query("select public.redeem_reward($1, $2, gen_random_uuid())", [qrToken, rewardId]);
    const second = redeem(db, staff.authUid, qrToken, rewardId);
    expect(await stateAfter(second, 300)).toBe("pending"); // waits for the card lock
    await first.commit();

    await expect(second).rejects.toThrow(/insufficient_stamps/);
    expect(await balance(db, cardId)).toBe(0);
    expect(await count(db, "select 1 from public.reward_redemptions")).toBe(1);
  });

  it("refuses an inactive reward, one outside its validity window, and one from another program", async () => {
    const { programId } = await createActiveProgram(db);
    const { cardId, qrToken } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 10);
    const staff = await createEmployee(db);

    const inactive = await createReward(db, programId, { is_active: false });
    await expect(redeem(db, staff.authUid, qrToken, inactive)).rejects.toThrow(/reward_not_available/);

    const expired = await createReward(db, programId, { valid_until: new Date(Date.now() - 60_000).toISOString() });
    await expect(redeem(db, staff.authUid, qrToken, expired)).rejects.toThrow(/reward_not_available/);

    const future = await createReward(db, programId, { valid_from: new Date(Date.now() + 86_400_000).toISOString() });
    await expect(redeem(db, staff.authUid, qrToken, future)).rejects.toThrow(/reward_not_available/);

    const { rows } = await db.pool.query("insert into public.loyalty_programs (name) values ('Other') returning id");
    const foreign = await createReward(db, rows[0].id);
    await expect(redeem(db, staff.authUid, qrToken, foreign)).rejects.toThrow(/reward_not_available/);
  });

  it("refuses a signed-in user who is not an employee", async () => {
    const { programId, rewardId } = await createActiveProgram(db);
    const { cardId, qrToken } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 10);
    await expect(redeem(db, randomUUID(), qrToken, rewardId)).rejects.toThrow(/not_authorized/);
  });
});

describe("reverse_stamp_transaction", () => {
  it("is reserved for the owner role", async () => {
    await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db, "staff");
    const { transaction_id } = await award(db, staff.authUid, qrToken);
    await expect(reverse(db, staff.authUid, transaction_id, "Mistake")).rejects.toThrow(/not_authorized/);
  });

  it("adds an opposite entry and keeps the original untouched", async () => {
    const { owner } = await createActiveProgram(db);
    const { qrToken, cardId } = await createCard(db);
    const staff = await createEmployee(db);
    const { transaction_id } = await award(db, staff.authUid, qrToken);
    const result = await reverse(db, owner.authUid, transaction_id, "Wrong customer");
    expect(result).toMatchObject({ balance: 0, duplicate: false });
    const { rows } = await db.pool.query(
      "select id, type, delta, reverses_transaction_id, reason, employee_id from public.stamp_transactions where card_id = $1 order by created_at",
      [cardId],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: transaction_id, type: "earn", delta: 1, reverses_transaction_id: null });
    expect(rows[1]).toMatchObject({
      type: "reversal",
      delta: -1,
      reverses_transaction_id: transaction_id,
      reason: "Wrong customer",
      employee_id: owner.employeeId,
    });
    expect(await count(db, "select 1 from public.audit_logs where action = 'stamp.reverse'")).toBe(1);
  });

  it("returns the original reversal when retried with the same key", async () => {
    const { owner } = await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const { transaction_id } = await award(db, owner.authUid, qrToken);
    const key = randomUUID();
    const first = await reverse(db, owner.authUid, transaction_id, "Mistake", key);
    const retry = await reverse(db, owner.authUid, transaction_id, "Mistake", key);
    expect(retry).toMatchObject({ transaction_id: first.transaction_id, duplicate: true });
  });

  it("refuses to reverse the same transaction twice", async () => {
    const { owner } = await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const { transaction_id } = await award(db, owner.authUid, qrToken);
    await reverse(db, owner.authUid, transaction_id, "Mistake");
    await expect(reverse(db, owner.authUid, transaction_id, "Again")).rejects.toThrow(/already_reversed/);
  });

  it("refuses a second reversal that arrives while the first is still running", async () => {
    const { owner } = await createActiveProgram(db);
    const { qrToken, cardId } = await createCard(db);
    await award(db, owner.authUid, qrToken);
    const { transaction_id } = await award(db, owner.authUid, qrToken);

    const first = await openTx(db, owner.authUid);
    await first.query("select public.reverse_stamp_transaction($1, 'Mistake', gen_random_uuid())", [transaction_id]);
    const second = reverse(db, owner.authUid, transaction_id, "Mistake");
    expect(await stateAfter(second, 300)).toBe("pending"); // waits for the card lock
    await first.commit();

    await expect(second).rejects.toThrow(/already_reversed/);
    expect(await balance(db, cardId)).toBe(1);
  });

  it("requires a reason and refuses to reverse a reversal", async () => {
    const { owner } = await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const { transaction_id } = await award(db, owner.authUid, qrToken);
    await expect(reverse(db, owner.authUid, transaction_id, null)).rejects.toThrow(/reason_required/);
    await expect(reverse(db, owner.authUid, transaction_id, "   ")).rejects.toThrow(/reason_required/);
    const reversal = await reverse(db, owner.authUid, transaction_id, "Mistake");
    await expect(reverse(db, owner.authUid, reversal.transaction_id, "Undo")).rejects.toThrow(/not_reversible/);
  });

  it("refuses a reversal that would make the balance negative", async () => {
    const { owner, rewardId } = await createActiveProgram(db, { required_stamps: 3 });
    const { qrToken } = await createCard(db);
    const first = await award(db, owner.authUid, qrToken);
    await award(db, owner.authUid, qrToken);
    await award(db, owner.authUid, qrToken);
    await redeem(db, owner.authUid, qrToken, rewardId);
    await expect(reverse(db, owner.authUid, first.transaction_id, "Mistake")).rejects.toThrow(/balance_would_be_negative/);
  });

  it("gives the stamps back when a redemption is reversed", async () => {
    const { owner, rewardId } = await createActiveProgram(db, { required_stamps: 3 });
    const { qrToken, cardId } = await createCard(db);
    for (let i = 0; i < 3; i++) await award(db, owner.authUid, qrToken);
    const { redemption_id } = await redeem(db, owner.authUid, qrToken, rewardId);
    const { rows } = await db.pool.query("select stamp_transaction_id from public.reward_redemptions where id = $1", [
      redemption_id,
    ]);
    await reverse(db, owner.authUid, rows[0].stamp_transaction_id, "Customer changed mind");
    expect(await balance(db, cardId)).toBe(3);
  });

  it("returns not_found for an unknown transaction", async () => {
    const { owner } = await createActiveProgram(db);
    await expect(reverse(db, owner.authUid, randomUUID(), "Mistake")).rejects.toThrow(/transaction_not_found/);
  });
});
