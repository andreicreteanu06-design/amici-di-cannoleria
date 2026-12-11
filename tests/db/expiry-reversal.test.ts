/**
 * DATABASE tests (real PostgreSQL 17 + Supabase stub) for migration 1300: inactivity expiry, reversals,
 * a paused program and the order of ledger rows. The ledger stays append-only: these checks read rows,
 * none edits them.
 */
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import {
  asUser,
  award,
  balance,
  count,
  createActiveProgram,
  createCard,
  createEmployee,
  createRegisteredCustomer,
  createReward,
  freshDb,
  insertTx,
  lockWaiters,
  openTx,
  redeem,
  reverse,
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
const ledger = (cardId: string) =>
  db.pool
    .query("select type, delta from public.stamp_transactions where card_id = $1 order by seq", [cardId])
    .then((r) => r.rows as { type: string; delta: number }[]);

/** Program state changes in the past, as [days ago, a program is active, expiry days]. The trigger records the present ones. */
async function timeline(...rows: [number, boolean, (number | null)?][]) {
  for (const [days, active, expiryDays] of rows) {
    await db.pool.query("insert into public.program_state_changes (at, is_active, expiry_days) values ($1, $2, $3)", [
      daysAgo(days),
      active,
      active ? (expiryDays ?? null) : null,
    ]);
  }
}

/** A stamp given by phone number, as the ledger records it (source 'phone'). */
const phoneStamp = (cardId: string, programId: string, at: Date) => insertTx(db, cardId, programId, "earn", 1, at, "phone");

const auditMark = (txId: string, action: string) =>
  db.pool.query("insert into public.audit_logs (action, target_table, target_id) values ($1, 'stamp_transactions', $2)", [action, txId]);

/** The program's updated_at at full precision (a JS Date would drop the microseconds and look stale). */
const programVersion = async (programId: string) =>
  (await db.pool.query("select updated_at::text as v from public.loyalty_programs where id = $1", [programId])).rows[0].v as string;

const setProgram = (programId: string, sql: string, params: unknown[] = []) =>
  db.pool.query(`update public.loyalty_programs set ${sql} where id = $1`, [programId, ...params]);

/** Expiry after 30 days: stamps 40 and 39 days ago, then today's visit records their expiry and 1 new stamp. */
async function expiredThenVisited() {
  const { programId, owner, rewardId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
  const card = await createCard(db);
  const old = await insertTx(db, card.cardId, programId, "earn", 1, daysAgo(40));
  await insertTx(db, card.cardId, programId, "earn", 1, daysAgo(39));
  const staff = await createEmployee(db);
  const today = await award(db, staff.authUid, card.qrToken);
  return { programId, owner, rewardId, staff, ...card, old, today };
}

describe("annulling an operation from before the card's last expiry (D2)", () => {
  it("adds a zero reversal: the balance, the original row and the stamp earned after the expiry stay", async () => {
    const c = await expiredThenVisited();
    const result = await reverse(db, c.owner.authUid, c.old, "Client greșit");
    expect(result).toMatchObject({ balance: 1, duplicate: false, balance_effect: false });
    expect(await ledger(c.cardId)).toEqual([
      { type: "earn", delta: 1 },
      { type: "earn", delta: 1 },
      { type: "expiry", delta: -2 },
      { type: "earn", delta: 1 },
      { type: "reversal", delta: 0 },
    ]);
    const { rows } = await db.pool.query(
      "select reverses_transaction_id, reason, employee_id from public.stamp_transactions where id = $1",
      [result.transaction_id],
    );
    expect(rows[0]).toEqual({ reverses_transaction_id: c.old, reason: "Client greșit", employee_id: c.owner.employeeId });
    const { rows: audit } = await db.pool.query("select actor_employee_id, metadata from public.audit_logs where action = 'stamp.reverse'");
    expect(audit).toEqual([
      { actor_employee_id: c.owner.employeeId, metadata: { reverses: c.old, delta: 0, reason: "Client greșit", balance_effect: false } },
    ]);
    expect(await count(db, "select 1 from public.stamp_transactions where id = $1 and type = 'earn' and delta = 1", [c.old])).toBe(1);
  });

  it("gives no expired stamps back for an old reward, and the statistics stop counting what was annulled", async () => {
    const { programId, owner, rewardId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const { cardId, qrToken } = await createCard(db);
    const staff = await createEmployee(db);
    const stamps = await insertTx(db, cardId, programId, "earn", 4);
    const { redemption_id } = await redeem(db, staff.authUid, qrToken, rewardId); // 3 stamps, 1 left
    await insertTx(db, cardId, programId, "expiry", -1); // the stamp left expired later
    await insertTx(db, cardId, programId, "earn", 1);
    const overview = async () =>
      (await asUser<{ r: { stamps_total: number; redemptions_total: number } }>(db, owner.authUid, "select public.admin_overview() as r"))[0].r;
    expect(await overview()).toMatchObject({ stamps_total: 5, redemptions_total: 1 });
    const { rows } = await db.pool.query("select stamp_transaction_id as id from public.reward_redemptions where id = $1", [redemption_id]);
    expect(await reverse(db, owner.authUid, rows[0].id, "Recompensă greșită")).toMatchObject({ balance: 1, balance_effect: false });
    expect(await reverse(db, owner.authUid, stamps, "Ștampile date greșit")).toMatchObject({ balance: 1, balance_effect: false });
    expect(await overview()).toMatchObject({ stamps_total: 1, redemptions_total: 0 });
    expect(await balance(db, cardId)).toBe(1);
  });

  it("still reverses what happened after the expiry, including the stamp given in the visit that recorded it", async () => {
    const c = await expiredThenVisited();
    await award(db, c.staff.authUid, c.qrToken);
    await award(db, c.staff.authUid, c.qrToken);
    const { redemption_id } = await redeem(db, c.staff.authUid, c.qrToken, c.rewardId);
    const { rows } = await db.pool.query("select stamp_transaction_id from public.reward_redemptions where id = $1", [redemption_id]);
    expect(await reverse(db, c.owner.authUid, rows[0].stamp_transaction_id, "Wrong reward")).toMatchObject({ balance: 3, balance_effect: true });
    // Same timestamp as the expiry row (one transaction), and written after it.
    expect(await reverse(db, c.owner.authUid, c.today.transaction_id, "Wrong customer")).toMatchObject({ balance: 2, balance_effect: true });
  });

  it("replays an annulment with the same key, refuses a second one, and stays owner-only", async () => {
    const c = await expiredThenVisited();
    const key = randomUUID();
    const first = await reverse(db, c.owner.authUid, c.old, "Greșeală", key);
    expect(await reverse(db, c.owner.authUid, c.old, "Greșeală", key)).toMatchObject({
      transaction_id: first.transaction_id,
      balance: 1,
      duplicate: true,
    });
    await expect(reverse(db, c.owner.authUid, c.old, "Greșeală")).rejects.toThrow(/already_reversed/);
    await expect(reverse(db, c.staff.authUid, c.today.transaction_id, "Greșeală")).rejects.toThrow(/not_authorized/);
    expect(await count(db, "select 1 from public.stamp_transactions where type = 'reversal'")).toBe(1);
  });

  it("replays a reversal made before the expiry was recorded instead of annulling again", async () => {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 1, daysAgo(20), "qr");
    const mistaken = await insertTx(db, cardId, programId, "earn", 1, daysAgo(19), "qr");
    const key = randomUUID();
    const first = await reverse(db, owner.authUid, mistaken, "Mistake", key); // the balance is still valid
    expect(first).toMatchObject({ balance: 1, balance_effect: true });
    await insertTx(db, cardId, programId, "expiry", -1); // the stamp left expires later
    expect(await reverse(db, owner.authUid, mistaken, "Mistake", key)).toMatchObject({
      transaction_id: first.transaction_id,
      duplicate: true,
      balance_effect: true,
    });
    expect(await ledger(cardId)).toContainEqual({ type: "reversal", delta: -1 });
    expect(await count(db, "select 1 from public.stamp_transactions where type = 'reversal'")).toBe(1);
  });

  it("makes a reversal wait for a visit that is recording an expiry, then annuls without touching the balance", async () => {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const { cardId, qrToken } = await createCard(db);
    const old = await insertTx(db, cardId, programId, "earn", 1, daysAgo(40));
    await insertTx(db, cardId, programId, "earn", 1, daysAgo(39));
    const staff = await createEmployee(db);
    const visit = await openTx(db, staff.authUid);
    await visit.query("select public.award_stamp($1, gen_random_uuid(), null, null)", [qrToken]);
    const call = reverse(db, owner.authUid, old, "Wrong customer");
    await lockWaiters(db, 1); // waits for the card lock
    await visit.commit();
    expect(await call).toMatchObject({ balance: 1, balance_effect: false });
    expect((await ledger(cardId)).at(-1)).toEqual({ type: "reversal", delta: 0 });
  });

  it("accepts a zero delta only on a reversal", async () => {
    const { programId } = await createActiveProgram(db);
    const { cardId } = await createCard(db);
    for (const type of ["earn", "signup_bonus", "redemption", "expiry"]) {
      await expect(insertTx(db, cardId, programId, type, 0), type).rejects.toThrow(/check constraint/);
    }
  });
});

describe("annulling when the balance expired with no visit since (the expiry is not in the ledger yet)", () => {
  /** Expiry after 30 days and a last visit 40 days ago: the balance is 0 but no expiry row exists. */
  async function silentlyExpired() {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const card = await createCard(db);
    return { programId, owner, ...card };
  }

  it("records the expiry first, then annuls a stamp with delta 0, keeping the reason, the author and the audit", async () => {
    const c = await silentlyExpired();
    const stamp = await insertTx(db, c.cardId, c.programId, "earn", 2, daysAgo(40), "qr");
    const detail = async () =>
      (await asUser<{ r: { transactions: { id: string; before_expiry: boolean }[] } }>(db, c.owner.authUid, "select public.admin_customer_detail($1) as r", [
        c.customerId,
      ]))[0].r;
    expect((await detail()).transactions.find((t) => t.id === stamp)?.before_expiry).toBe(true); // warned before the click
    const result = await reverse(db, c.owner.authUid, stamp, "Client greșit");
    expect(result).toMatchObject({ balance: 0, duplicate: false, balance_effect: false });
    expect(await ledger(c.cardId)).toEqual([
      { type: "earn", delta: 2 },
      { type: "expiry", delta: -2 },
      { type: "reversal", delta: 0 },
    ]);
    const { rows } = await db.pool.query("select reason, employee_id from public.stamp_transactions where id = $1", [result.transaction_id]);
    expect(rows[0]).toEqual({ reason: "Client greșit", employee_id: c.owner.employeeId });
    const { rows: audit } = await db.pool.query("select actor_employee_id, metadata from public.audit_logs where action = 'stamp.reverse'");
    expect(audit).toEqual([
      { actor_employee_id: c.owner.employeeId, metadata: { reverses: stamp, delta: 0, reason: "Client greșit", balance_effect: false } },
    ]);
  });

  it("does the same for a reward, and a replay with the same key records nothing more", async () => {
    const c = await silentlyExpired();
    await insertTx(db, c.cardId, c.programId, "earn", 5, daysAgo(40), "qr");
    const reward = await insertTx(db, c.cardId, c.programId, "redemption", -3, daysAgo(39));
    const key = randomUUID();
    expect(await reverse(db, c.owner.authUid, reward, "Recompensă greșită", key)).toMatchObject({ balance: 0, balance_effect: false });
    expect(await reverse(db, c.owner.authUid, reward, "Recompensă greșită", key)).toMatchObject({
      balance: 0,
      duplicate: true,
      balance_effect: false,
    });
    expect(await ledger(c.cardId)).toEqual([
      { type: "earn", delta: 5 },
      { type: "redemption", delta: -3 },
      { type: "expiry", delta: -2 },
      { type: "reversal", delta: 0 },
    ]);
  });

  it("records the expiry once when a visit arrives while the annulment holds the card", async () => {
    const c = await silentlyExpired();
    const stamp = await insertTx(db, c.cardId, c.programId, "earn", 2, daysAgo(40), "qr");
    const annul = await openTx(db, c.owner.authUid);
    await annul.query("select public.reverse_stamp_transaction($1, 'Greșeală', gen_random_uuid())", [stamp]);
    const staff = await createEmployee(db);
    const visit = award(db, staff.authUid, c.qrToken);
    await lockWaiters(db, 1);
    await annul.commit();
    expect((await visit).balance).toBe(1);
    expect(await ledger(c.cardId)).toEqual([
      { type: "earn", delta: 2 },
      { type: "expiry", delta: -2 },
      { type: "reversal", delta: 0 },
      { type: "earn", delta: 1 },
    ]);
  });
});

describe("which reversed operations still count as a visit (D1)", () => {
  // Expiry after 30 days and a real visit 40 days ago: the balance shows whether the reversed operation counts.
  async function oldVisit() {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const card = await createCard(db);
    await insertTx(db, card.cardId, programId, "earn", 5, daysAgo(40));
    return { programId, owner, ...card };
  }

  it("counts a reversed reward: the customer was at the counter", async () => {
    const c = await oldVisit();
    const reward = await insertTx(db, c.cardId, c.programId, "redemption", -3, daysAgo(5));
    expect((await reverse(db, c.owner.authUid, reward, "Recompensă greșită")).balance).toBe(5);
  });

  it("counts a reversed stamp given with the QR: the customer's phone was at the counter", async () => {
    const c = await oldVisit();
    const stamp = await insertTx(db, c.cardId, c.programId, "earn", 1, daysAgo(5), "qr");
    expect((await reverse(db, c.owner.authUid, stamp, "Comandă anulată")).balance).toBe(5);
  });

  it("does not count a reversed stamp whose source is unknown: nothing shows the customer was there", async () => {
    const c = await oldVisit();
    const stamp = await insertTx(db, c.cardId, c.programId, "earn", 1, daysAgo(5));
    expect(await db.pool.query("select source from public.stamp_transactions where id = $1", [stamp]).then((r) => r.rows[0].source)).toBe("unknown");
    expect((await reverse(db, c.owner.authUid, stamp, "Corecție")).balance).toBe(0);
  });

  it("reads the source from the ledger row, never from audit_logs", async () => {
    const qr = await oldVisit();
    const qrStamp = await insertTx(db, qr.cardId, qr.programId, "earn", 1, daysAgo(5), "qr");
    await auditMark(qrStamp, "stamp.award_without_qr"); // a stray audit row changes nothing
    expect((await reverse(db, qr.owner.authUid, qrStamp, "Comandă anulată")).balance).toBe(5);
    const phone = await createCard(db);
    await insertTx(db, phone.cardId, qr.programId, "earn", 5, daysAgo(40));
    const phoneOnly = await phoneStamp(phone.cardId, qr.programId, daysAgo(5)); // no audit row at all
    expect((await reverse(db, qr.owner.authUid, phoneOnly, "Număr greșit")).balance).toBe(0);
    await expect(db.pool.query("update public.stamp_transactions set source = 'qr' where id = $1", [phoneOnly])).rejects.toThrow(/append-only/);
  });

  it("does not count a reversed stamp given by phone number, so the old balance expires", async () => {
    const c = await oldVisit();
    const stamp = await phoneStamp(c.cardId, c.programId, daysAgo(5));
    expect((await reverse(db, c.owner.authUid, stamp, "Număr greșit")).balance).toBe(0);
    const staff = await createEmployee(db);
    expect((await award(db, staff.authUid, c.qrToken)).balance).toBe(1);
    expect(await ledger(c.cardId)).toContainEqual({ type: "expiry", delta: -5 });
  });

  it("tells the two apart on real stamps: award_stamp_by_phone marks its stamp, award_stamp does not", async () => {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const staff = await createEmployee(db);
    const lastVisit = async (cardId: string) =>
      (await db.pool.query("select private.card_last_visit($1) as v", [cardId])).rows[0].v as Date;

    const byPhone = await createRegisteredCustomer(db);
    await insertTx(db, byPhone.cardId, programId, "earn", 1, daysAgo(10));
    await asUser(db, staff.authUid, "select public.award_stamp_by_phone($1, gen_random_uuid(), null)", [byPhone.phone]);
    const { rows } = await db.pool.query("select id from public.stamp_transactions where card_id = $1 order by seq desc limit 1", [
      byPhone.cardId,
    ]);
    await reverse(db, owner.authUid, rows[0].id, "Număr greșit");
    expect((await lastVisit(byPhone.cardId)).getTime()).toBeLessThan(daysAgo(9).getTime());

    const byQr = await createCard(db);
    await insertTx(db, byQr.cardId, programId, "earn", 1, daysAgo(10));
    const { transaction_id } = await award(db, staff.authUid, byQr.qrToken);
    await reverse(db, owner.authUid, transaction_id, "Comandă anulată");
    expect((await lastVisit(byQr.cardId)).getTime()).toBeGreaterThan(daysAgo(1).getTime());

    const sources = await db.pool.query("select source from public.stamp_transactions where id = any($1) order by source", [
      [rows[0].id, transaction_id],
    ]);
    expect(sources.rows.map((r) => r.source)).toEqual(["phone", "qr"]);
  });

  it("uses the same rule for the owner's last visit in the customer list as for the balance", async () => {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const realVisit = daysAgo(40);
    const phone = await createCard(db);
    const qr = await createCard(db);
    for (const c of [phone, qr]) await insertTx(db, c.cardId, programId, "earn", 2, realVisit);
    await reverse(db, owner.authUid, await phoneStamp(phone.cardId, programId, daysAgo(5)), "Număr greșit");
    const qrStamp = daysAgo(5);
    await reverse(db, owner.authUid, await insertTx(db, qr.cardId, programId, "earn", 1, qrStamp, "qr"), "Comandă anulată");
    const [{ r }] = await asUser<{ r: { rows: { id: string; last_visit_at: string; balance: number }[] } }>(
      db,
      owner.authUid,
      "select public.admin_list_customers(null, null, 25, 0) as r",
    );
    const row = (id: string) => r.rows.find((x) => x.id === id)!;
    expect(new Date(row(phone.customerId).last_visit_at).getTime()).toBe(realVisit.getTime());
    expect(row(phone.customerId).balance).toBe(0);
    expect(new Date(row(qr.customerId).last_visit_at).getTime()).toBe(qrStamp.getTime());
    expect(row(qr.customerId).balance).toBe(2);
  });
});

describe("a pause does not use up the expiry days (D3)", () => {
  it("keeps the days left across a pause, continues them after the restart and records the expiry when they run out", async () => {
    const { programId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    await timeline([60, true, 30], [35, false], [15, true, 30]); // a 20-day pause
    const kept = await createCard(db);
    await insertTx(db, kept.cardId, programId, "earn", 2, daysAgo(40)); // 5 + 15 active days
    const spent = await createCard(db);
    await insertTx(db, spent.cardId, programId, "earn", 2, daysAgo(52)); // 17 + 15 active days
    expect(await balance(db, kept.cardId)).toBe(2);
    expect(await balance(db, spent.cardId)).toBe(0);
    const staff = await createEmployee(db);
    expect((await award(db, staff.authUid, spent.qrToken)).balance).toBe(1);
    expect(await ledger(spent.cardId)).toEqual([
      { type: "earn", delta: 2 },
      { type: "expiry", delta: -2 },
      { type: "earn", delta: 1 },
    ]);
  });

  it("freezes balances while paused: a valid one stays, an expired one does not come back; no stamps or rewards", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    await timeline([60, true, 30], [20, false]);
    await setProgram(programId, "status = 'paused'");
    const valid = await createCard(db);
    await insertTx(db, valid.cardId, programId, "earn", 3, daysAgo(45)); // 25 active days before the pause
    const expired = await createCard(db);
    await insertTx(db, expired.cardId, programId, "earn", 3, daysAgo(55)); // 35 active days: expired before the pause
    expect(await balance(db, valid.cardId)).toBe(3);
    expect(await balance(db, expired.cardId)).toBe(0);
    const staff = await createEmployee(db);
    await expect(award(db, staff.authUid, valid.qrToken)).rejects.toThrow(/program_not_active/);
    await expect(redeem(db, staff.authUid, valid.qrToken, rewardId)).rejects.toThrow(/program_not_active/);
  });

  it("keeps a balance that expired before the pause expired, even when the rule becomes longer or none", async () => {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    await timeline([60, true, 30]);
    const { cardId, qrToken } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2, daysAgo(40));
    await setProgram(programId, "status = 'paused'");
    await setProgram(programId, "status = 'draft', approved_by = null, approved_at = null");
    await setProgram(programId, "stamp_inactivity_expiry_days = null");
    await setProgram(programId, "status = 'active', approved_by = $2, approved_at = now()", [owner.employeeId]);
    expect(await balance(db, cardId)).toBe(0);
    const staff = await createEmployee(db);
    expect((await award(db, staff.authUid, qrToken)).balance).toBe(1);
    expect(await ledger(cardId)).toContainEqual({ type: "expiry", delta: -2 });
  });

  it("gives active balances a rule changed during the pause in full from the restart, not from the last visit", async () => {
    const { programId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    await timeline([60, true, null], [45, false], [29, true, 30]); // no expiry, a pause, 30 days since a restart 29 days ago
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2, daysAgo(50));
    expect(await balance(db, cardId)).toBe(2);
  });

  it("does not carry the days left over a rule change: the new rule runs out 30 days after the restart", async () => {
    const { programId } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    await timeline([100, true, 90], [60, false], [35, true, 30]); // 80 of 90 days were left at the pause
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2, daysAgo(70));
    expect(await balance(db, cardId)).toBe(0);
  });

  it("records each change of the live rule from the program itself, and keeps that history append-only", async () => {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: null });
    const { cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 2, daysAgo(40));
    await setProgram(programId, "status = 'paused'");
    await setProgram(programId, "status = 'draft', approved_by = null, approved_at = null");
    await setProgram(programId, "stamp_inactivity_expiry_days = 30");
    await setProgram(programId, "status = 'active', approved_by = $2, approved_at = now()", [owner.employeeId]);
    const { rows } = await db.pool.query("select is_active, expiry_days from public.program_state_changes order by at, id");
    expect(rows).toEqual([
      { is_active: true, expiry_days: null },
      { is_active: false, expiry_days: null },
      { is_active: true, expiry_days: 30 },
    ]);
    expect(await balance(db, cardId)).toBe(2); // 30 days from the restart, not from the visit 40 days ago
    await expect(db.pool.query("update public.program_state_changes set is_active = true")).rejects.toThrow(/append-only/);
    await expect(db.pool.query("delete from public.program_state_changes")).rejects.toThrow(/append-only/);
  });
});

describe("a pause or a deactivated reward against an operation in progress", () => {
  const pauseAs = (programId: string, ownerUid: string, version: string) =>
    asUser(db, ownerUid, "select public.admin_set_program_status('pause', $1)", [version]).then(() => programId);

  async function setup() {
    const p = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const card = await createCard(db);
    await insertTx(db, card.cardId, p.programId, "earn", 5, daysAgo(1), "qr");
    const staff = await createEmployee(db);
    return { ...p, ...card, staff };
  }

  for (const op of ["stamp", "reward"] as const) {
    const call = (c: Awaited<ReturnType<typeof setup>>) =>
      op === "stamp"
        ? "select public.award_stamp($1, gen_random_uuid(), null, null)"
        : `select public.redeem_reward($1, '${c.rewardId}', gen_random_uuid())`;

    it(`lets a ${op} that locked the live program first finish; the pause waits for it`, async () => {
      const c = await setup();
      const version = await programVersion(c.programId);
      // The window: the operation has read the live program and waits for the card, its row not written yet.
      // (Once written, the row's foreign key lock on the program already makes a pause wait.)
      const holder = await db.pool.connect();
      await holder.query("begin");
      await holder.query("select 1 from public.loyalty_cards where id = $1 for update", [c.cardId]);
      const operation = asUser(db, c.staff.authUid, call(c), [c.qrToken]);
      await lockWaiters(db, 1);
      const pause = pauseAs(c.programId, c.owner.authUid, version);
      await lockWaiters(db, 2);
      await holder.query("commit");
      holder.release();
      await operation;
      await pause;
      const { rows } = await db.pool.query(
        `select (select max(created_at) from public.stamp_transactions where card_id = $1) < (select max(at) from public.program_state_changes) as before`,
        [c.cardId],
      );
      expect(rows[0].before).toBe(true); // the timeline puts the pause after the operation it waited for
      expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [c.cardId])).toBe(2);
    });

    it(`refuses a ${op} that reaches the program after a pause, and writes nothing`, async () => {
      const c = await setup();
      const pause = await openTx(db, c.owner.authUid);
      await pause.query("select public.admin_set_program_status('pause', $1)", [await programVersion(c.programId)]);
      const operation = asUser(db, c.staff.authUid, call(c), [c.qrToken]);
      await lockWaiters(db, 1);
      await pause.commit();
      await expect(operation).rejects.toThrow(/program_not_active/);
      expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [c.cardId])).toBe(1);
      expect(await count(db, "select 1 from public.reward_redemptions")).toBe(0);
    });
  }

  it("goes on with the operation when the pause is cancelled", async () => {
    const c = await setup();
    const client = await db.pool.connect();
    await client.query("begin");
    await client.query("update public.loyalty_programs set status = 'paused' where id = $1", [c.programId]);
    const stamp = award(db, c.staff.authUid, c.qrToken);
    await lockWaiters(db, 1);
    await client.query("rollback");
    client.release();
    expect((await stamp).balance).toBe(6);
  });

  it("refuses a reward the owner deactivated while the redemption waited", async () => {
    const c = await setup();
    const other = await createReward(db, c.programId);
    const owner = await openTx(db, c.owner.authUid);
    await owner.query("select public.admin_set_reward_active($1, false)", [other]);
    const redemption = redeem(db, c.staff.authUid, c.qrToken, other);
    await lockWaiters(db, 1);
    await owner.commit();
    await expect(redemption).rejects.toThrow(/reward_not_available/);
    expect(await count(db, "select 1 from public.reward_redemptions")).toBe(0);
  });

  it("waits for any change of the reward row, not only for the owner's function (reward lock)", async () => {
    const c = await setup();
    const client = await db.pool.connect();
    await client.query("begin");
    await client.query("update public.rewards set is_active = false where id = $1", [c.rewardId]);
    const redemption = redeem(db, c.staff.authUid, c.qrToken, c.rewardId);
    await lockWaiters(db, 1);
    await client.query("commit");
    client.release();
    await expect(redemption).rejects.toThrow(/reward_not_available/);
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [c.cardId])).toBe(1);
  });

  it("does not deadlock: program then card for an operation, the program alone for a pause, the card then the program key for a reversal", async () => {
    const c = await setup();
    const version = await programVersion(c.programId);
    const holder = await db.pool.connect(); // another writer already holding the card, e.g. a reversal
    await holder.query("begin");
    await holder.query("select 1 from public.loyalty_cards where id = $1 for update", [c.cardId]);
    const stamp = award(db, c.staff.authUid, c.qrToken); // holds the program, waits for the card
    await lockWaiters(db, 1);
    const pause = pauseAs(c.programId, c.owner.authUid, version); // waits for the program
    await lockWaiters(db, 2);
    // The writer's insert takes the program's key share lock while the pause is queued: it must not wait.
    const insert = holder.query(
      "insert into public.stamp_transactions (card_id, program_id, type, delta, source) values ($1, $2, 'earn', 1, 'qr')",
      [c.cardId, c.programId],
    );
    expect(await stateAfter(insert, 1000)).toBe("fulfilled");
    await holder.query("commit");
    holder.release();
    expect((await stamp).balance).toBe(7);
    await pause;
    expect(await db.pool.query("select status from public.loyalty_programs where id = $1", [c.programId]).then((r) => r.rows[0].status)).toBe("paused");
  });
});

describe("the ledger order is guarded, not only numbered", () => {
  it("keeps the sequence at CACHE 1 without cycling, one number per card, and numbering only in the trigger", async () => {
    const { rows } = await db.pool.query(
      `select s.cache_size::int, s.cycle,
              (select bool_or(i.indisunique) from pg_index i
               where i.indrelid = 'public.stamp_transactions'::regclass and pg_get_indexdef(i.indexrelid) like '%(card_id, seq)') as unique_card_seq,
              (select column_default from information_schema.columns
               where table_schema = 'public' and table_name = 'stamp_transactions' and column_name = 'seq') as seq_default
       from pg_sequences s where s.schemaname = 'public' and s.sequencename = 'stamp_transactions_seq'`,
    );
    expect(rows).toEqual([{ cache_size: 1, cycle: false, unique_card_seq: true, seq_default: null }]);
  });

  it("refuses a row whose number is not above the card's last one, even when the card does not use that number", async () => {
    const { programId } = await createActiveProgram(db);
    const a = await createCard(db);
    const b = await createCard(db);
    await insertTx(db, a.cardId, programId, "earn", 1); // seq 1
    await insertTx(db, b.cardId, programId, "earn", 1); // seq 2
    await insertTx(db, a.cardId, programId, "earn", 1); // seq 3
    await db.pool.query("select setval('public.stamp_transactions_seq', 1)"); // next is 2: free on card a, but below its 3
    await expect(insertTx(db, a.cardId, programId, "earn", 1)).rejects.toThrow(/ledger_order_violation/);
    expect(await balance(db, a.cardId)).toBe(2);
  });

  it("turns a sequence cache above 1 into an error instead of a silently wrong order", async () => {
    const { programId } = await createActiveProgram(db);
    const x = await createCard(db);
    const y = await createCard(db);
    await db.pool.query("alter sequence public.stamp_transactions_seq cache 20");
    const a = await db.pool.connect();
    const b = await db.pool.connect();
    const write = (client: typeof a, cardId: string) =>
      client.query("insert into public.stamp_transactions (card_id, program_id, type, delta, source) values ($1, $2, 'earn', 1, 'qr')", [
        cardId,
        programId,
      ]);
    try {
      await write(a, y.cardId); // a takes a block of 20 numbers
      await write(b, x.cardId); // b takes the next block
      await expect(write(a, x.cardId)).rejects.toThrow(/ledger_order_violation/); // a's next number is lower than b's
    } finally {
      a.release();
      b.release();
    }
  });
});

describe("the order of ledger rows", () => {
  it("numbers rows in the order they were written under the card lock, so a legitimate reversal is not taken for an annulment", async () => {
    const { programId, owner } = await createActiveProgram(db, { stamp_inactivity_expiry_days: 30 });
    const a = await createRegisteredCustomer(db);
    await insertTx(db, a.cardId, programId, "earn", 2, daysAgo(40));
    const ana = await createEmployee(db);
    const ion = await createEmployee(db);

    // Ana's second request starts first but waits for her first one (the per-employee phone lookup lock);
    // meanwhile Ion scans the card and records the expiry.
    const anaFirst = await openTx(db, ana.authUid);
    await anaFirst.query("select public.staff_find_customer('+40799999999')");
    const anaSecond = await openTx(db, ana.authUid);
    const byPhone = anaSecond
      .query("select public.award_stamp_by_phone($1, gen_random_uuid(), null) as r", [a.phone])
      .then(async (r) => (await anaSecond.commit(), r.rows[0].r));
    await lockWaiters(db, 1);
    await award(db, ion.authUid, a.qrToken);
    await anaFirst.commit();
    expect(await byPhone).toMatchObject({ stamps_awarded: 1, balance: 2 });

    const { rows } = await db.pool.query(
      "select id, type, employee_id, created_at from public.stamp_transactions where card_id = $1 order by seq",
      [a.cardId],
    );
    expect(rows.map((r) => [r.type, r.employee_id])).toEqual([
      ["earn", null],
      ["expiry", null],
      ["earn", ion.employeeId],
      ["earn", ana.employeeId],
    ]);
    expect(rows[3].created_at.getTime()).toBeLessThan(rows[1].created_at.getTime()); // started before the expiry
    expect(await reverse(db, owner.authUid, rows[3].id, "Client greșit")).toMatchObject({ balance: 1, balance_effect: true });

    const types = (list: { type: string }[]) => list.map((t) => t.type);
    const [{ r: detail }] = await asUser<{ r: { transactions: { type: string }[] } }>(
      db,
      owner.authUid,
      "select public.admin_customer_detail($1) as r",
      [a.customerId],
    );
    const [{ r: card }] = await asUser<{ r: { transactions: { type: string }[] } }>(db, a.authUid, "select public.get_my_card() as r");
    const newestFirst = ["reversal", "earn", "earn", "expiry", "earn"];
    expect(types(detail.transactions)).toEqual(newestFirst);
    expect(types(card.transactions)).toEqual(newestFirst);
    const [{ r: ops }] = await asUser<{ r: { type: string; without_qr: boolean }[] }>(
      db,
      ion.authUid,
      "select public.staff_recent_operations(10) as r",
    );
    expect(ops.map((o) => [o.type, o.without_qr])).toEqual([
      ["reversal", false],
      ["earn", true],
      ["earn", false],
      ["earn", false],
    ]);
  });

  it("takes the card lock for every ledger insert, whoever writes it", async () => {
    const { programId } = await createActiveProgram(db);
    const { cardId } = await createCard(db);
    // A plain insert only takes the foreign key's share lock, which two writers can hold at once.
    const holder = await db.pool.connect();
    await holder.query("begin");
    await holder.query(
      "insert into public.stamp_transactions (card_id, program_id, type, delta) values ($1, $2, 'earn', 1)",
      [cardId, programId],
    );
    const insert = insertTx(db, cardId, programId, "earn", 1);
    await lockWaiters(db, 1);
    await holder.query("commit");
    holder.release();
    await insert;
    expect(await balance(db, cardId)).toBe(2);
  });
});

describe("applying migration 1300 to a database that already has data", () => {
  const MIGRATIONS = join(process.cwd(), "supabase", "migrations");
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  const m1300 = files.find((f) => f.includes("001300_"))!;

  /** A database with the Supabase stub and every migration before 1300. */
  async function before1300(): Promise<Db> {
    const conn = { host: "localhost", port: inject("pgPort"), user: "postgres", password: "postgres" };
    const name = `u_${randomUUID().replaceAll("-", "")}`;
    const admin = new Pool({ ...conn, database: "postgres", max: 1 });
    await admin.query(`create database ${name} encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0`);
    const pool = new Pool({ ...conn, database: name, max: 5 });
    // pool.end() resolves before its clients' sockets close, so `drop ... with (force)` can end one that is
    // still open: 57P01 on an idle client. Expected at teardown only; any other pool error still fails the run.
    let closing = false;
    pool.on("error", (error: Error & { code?: string }) => {
      if (!(closing && error.code === "57P01")) throw error;
    });
    const stub = readFileSync(join(process.cwd(), "tests", "db", "supabase-stub.sql"), "utf8");
    await pool.query(stub.replace(/^create role .*$/gm, "")); // roles belong to the server, the template created them
    for (const f of files.slice(0, files.indexOf(m1300))) await pool.query(readFileSync(join(MIGRATIONS, f), "utf8"));
    return {
      pool,
      drop: async () => {
        closing = true;
        await pool.end();
        await admin.query(`drop database ${name} with (force)`);
        await admin.end();
      },
    };
  }

  const migrate = (target: Db) => target.pool.query(readFileSync(join(MIGRATIONS, m1300), "utf8"));

  for (const status of ["active", "paused"] as const) {
    it(`numbers existing rows by created_at, an expiry before the stamp of its visit, and starts the history from a program that is ${status}`, async () => {
      const old = await before1300();
      try {
        const { programId } = await createActiveProgram(old, { stamp_inactivity_expiry_days: 30 });
        const { cardId } = await createCard(old);
        // Written in this physical order, which is not the order of the events.
        const second = await insertTx(old, cardId, programId, "earn", 1, daysAgo(45));
        const first = await insertTx(old, cardId, programId, "earn", 1, daysAgo(50));
        const visitAt = daysAgo(5); // one visit: both rows have its created_at
        const visit = await insertTx(old, cardId, programId, "earn", 1, visitAt);
        const expiry = await insertTx(old, cardId, programId, "expiry", -2, visitAt);
        if (status === "paused") await setProgramIn(old, programId, "status = 'paused'");

        await migrate(old);

        const { rows } = await old.pool.query("select id from public.stamp_transactions where card_id = $1 order by seq", [cardId]);
        expect(rows.map((r) => r.id)).toEqual([first, second, expiry, visit]);
        const history = await old.pool.query("select is_active, expiry_days from public.program_state_changes order by at, id");
        expect(history.rows).toEqual(
          status === "active"
            ? [{ is_active: true, expiry_days: 30 }]
            : [
                { is_active: true, expiry_days: 30 },
                { is_active: false, expiry_days: null },
              ],
        );
        expect(await balance(old, cardId)).toBe(1);
        const later = await insertTx(old, cardId, programId, "earn", 1);
        const { rows: last } = await old.pool.query("select id from public.stamp_transactions where card_id = $1 order by seq desc limit 1", [cardId]);
        expect(last[0].id).toBe(later);
      } finally {
        await old.drop();
      }
    });
  }

  it("stops and names the cards whose order the data cannot rebuild, and changes nothing", async () => {
    const old = await before1300();
    try {
      const { programId } = await createActiveProgram(old, { stamp_inactivity_expiry_days: 30 });
      const fine = await createCard(old);
      await insertTx(old, fine.cardId, programId, "earn", 1, daysAgo(3));
      // The phone-stamp race: Ana's stamp started before Ion's visit recorded the expiry, and was written after it.
      const race = await createCard(old);
      const now = new Date();
      await insertTx(old, race.cardId, programId, "earn", 2, daysAgo(40));
      await insertTx(old, race.cardId, programId, "expiry", -2, now);
      await insertTx(old, race.cardId, programId, "earn", 1, now);
      await insertTx(old, race.cardId, programId, "earn", 1, new Date(now.getTime() - 1000));
      // A reward dated before the stamps it used.
      const early = await createCard(old);
      await insertTx(old, early.cardId, programId, "earn", 3, daysAgo(2));
      await insertTx(old, early.cardId, programId, "redemption", -3, daysAgo(3));

      const error = (await migrate(old).catch((e: unknown) => e)) as { message: string; detail: string };
      expect(error.message).toBe("ledger_order_unresolved");
      expect(error.detail).toContain(race.cardId);
      expect(error.detail).toContain(early.cardId);
      expect(error.detail).not.toContain(fine.cardId);
      expect(await count(old, "select 1 from information_schema.columns where table_name = 'stamp_transactions' and column_name = 'seq'")).toBe(0);
      expect(await count(old, "select 1 where to_regclass('public.program_state_changes') is not null")).toBe(0);
    } finally {
      await old.drop();
    }
  });

  it("marks each old stamp's source from its audit rows, and 'unknown' where there is no evidence", async () => {
    const old = await before1300();
    try {
      const { programId } = await createActiveProgram(old, { stamp_inactivity_expiry_days: 30 });
      const staff = await createEmployee(old);
      const qr = await createCard(old);
      const viaQr = (await award(old, staff.authUid, qr.qrToken)).transaction_id; // award_stamp audits 'stamp.award'
      const customer = await createRegisteredCustomer(old);
      await asUser(old, staff.authUid, "select public.award_stamp_by_phone($1, gen_random_uuid(), null)", [customer.phone]);
      const { rows } = await old.pool.query("select id from public.stamp_transactions where card_id = $1", [customer.cardId]);
      const viaPhone = rows[0].id as string; // also audited as 'stamp.award_without_qr'
      const other = await createCard(old);
      const unaudited = await insertTx(old, other.cardId, programId, "earn", 1, daysAgo(2)); // not written by the app
      const bonus = await insertTx(old, other.cardId, programId, "signup_bonus", 1, daysAgo(3));

      await migrate(old);

      const sources = await old.pool.query("select id, source from public.stamp_transactions");
      const source = (id: string) => sources.rows.find((r) => r.id === id)?.source;
      expect([source(viaQr), source(viaPhone), source(unaudited), source(bonus)]).toEqual(["qr", "phone", "unknown", null]);
    } finally {
      await old.drop();
    }
  });
});

function setProgramIn(target: Db, programId: string, sql: string) {
  return target.pool.query(`update public.loyalty_programs set ${sql} where id = $1`, [programId]);
}
