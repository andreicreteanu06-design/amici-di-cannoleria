/**
 * Phase 8B.7: the owner reverses a stamp or a reward from the customer profile.
 * reverse_stamp_transaction itself is unchanged (base cases in redeem-reverse.test.ts); these tests add
 * the callers it must refuse, the remaining transaction types, and migration 1100: admin_customer_detail
 * now returns each ledger row's id, to the owner only.
 */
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
  createRegisteredCustomer,
  freshDb,
  insertTx,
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

type Detail = { card: { balance: number }; transactions: { id: string; type: string; delta: number; reversed: boolean }[] };
const detail = async (authUid: string | null, customerId: string) =>
  (await asUser<{ r: Detail }>(db, authUid, "select public.admin_customer_detail($1) as r", [customerId]))[0].r;

describe("admin_customer_detail transaction ids (migration 1100)", () => {
  it("gives the owner every ledger row with its id, the reversal flag and the ledger balance", async () => {
    const { owner } = await createActiveProgram(db);
    const { customerId, cardId, qrToken } = await createCard(db);
    const first = await award(db, owner.authUid, qrToken, { visit: "v-1" });
    const second = await award(db, owner.authUid, qrToken, { visit: "v-2" });
    await reverse(db, owner.authUid, first.transaction_id, "Client greșit");

    const d = await detail(owner.authUid, customerId);
    const { rows } = await db.pool.query("select id from public.stamp_transactions where card_id = $1", [cardId]);
    expect(d.transactions.map((t) => t.id).sort()).toEqual(rows.map((r) => r.id).sort());
    expect(d.transactions.find((t) => t.id === first.transaction_id)).toMatchObject({ type: "earn", reversed: true });
    expect(d.transactions.find((t) => t.id === second.transaction_id)).toMatchObject({ type: "earn", reversed: false });
    expect(d.card.balance).toBe(await balance(db, cardId));
  });

  it("stays closed to staff, customers, disabled owners and anonymous visitors", async () => {
    await createActiveProgram(db);
    const { customerId } = await createCard(db);
    const staff = await createEmployee(db, "staff");
    const disabledOwner = await createEmployee(db, "admin", "disabled");
    const customer = await createRegisteredCustomer(db);
    for (const uid of [staff.authUid, disabledOwner.authUid, customer.authUid]) {
      await expect(detail(uid, customerId)).rejects.toThrow(/not_authorized/);
    }
    await expect(detail(null, customerId)).rejects.toThrow(/permission denied/);
  });

  it("does not give transaction ids to staff, and gives a customer only the ids of their own rows", async () => {
    const { owner } = await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const customer = await createRegisteredCustomer(db);
    const other = await createRegisteredCustomer(db);
    const { transaction_id } = await award(db, staff.authUid, customer.qrToken);

    const staffView = await asUser(db, staff.authUid, "select public.staff_recent_operations() as r");
    const preview = await asUser(db, staff.authUid, "select public.staff_card_preview($1) as r", [customer.qrToken]);
    for (const view of [staffView, preview]) expect(JSON.stringify(view)).not.toContain(transaction_id);
    // get_my_card (migration 600) lists the customer's own last rows with their ids; another customer never sees them
    expect(JSON.stringify(await asUser(db, other.authUid, "select public.get_my_card() as r"))).not.toContain(transaction_id);
    // the owner does see it
    expect(JSON.stringify(await detail(owner.authUid, customer.customerId))).toContain(transaction_id);
  });
});

describe("reverse_stamp_transaction for the owner's profile screen", () => {
  it("refuses customers, disabled owners and anonymous visitors, and records nothing", async () => {
    const { owner } = await createActiveProgram(db);
    const { qrToken, cardId } = await createCard(db);
    const { transaction_id } = await award(db, owner.authUid, qrToken);
    const disabledOwner = await createEmployee(db, "admin", "disabled");
    const customer = await createRegisteredCustomer(db);
    for (const uid of [customer.authUid, disabledOwner.authUid]) {
      await expect(reverse(db, uid, transaction_id, "Greșeală")).rejects.toThrow(/not_authorized/);
    }
    await expect(reverse(db, null as never, transaction_id, "Greșeală")).rejects.toThrow(/permission denied/);
    expect(await count(db, "select 1 from public.stamp_transactions where type = 'reversal'")).toBe(0);
    expect(await balance(db, cardId)).toBe(1);
  });

  it("reverses a signup bonus, and refuses expiry rows and reversals", async () => {
    const { owner, programId } = await createActiveProgram(db);
    const { cardId } = await createCard(db);
    // The expiry comes first, so the bonus is reversed with its delta: one older than an expiry gets delta 0 (expiry-reversal.test.ts).
    const expiry = await insertTx(db, cardId, programId, "expiry", -1);
    const bonus = await insertTx(db, cardId, programId, "signup_bonus", 2);
    const earn = await insertTx(db, cardId, programId, "earn", 1);
    expect(await reverse(db, owner.authUid, bonus, "Bonus dat din greșeală")).toMatchObject({ balance: 0, duplicate: false });
    await expect(reverse(db, owner.authUid, expiry, "Greșeală")).rejects.toThrow(/not_reversible/);
    const { rows } = await db.pool.query("select id from public.stamp_transactions where reverses_transaction_id = $1", [bonus]);
    await expect(reverse(db, owner.authUid, rows[0].id, "Anulez anularea")).rejects.toThrow(/not_reversible/);
    expect(await balance(db, cardId)).toBe(0);
    expect(earn).toBeTruthy();
  });

  it("refuses an idempotency key already used for another transaction", async () => {
    const { owner } = await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const a = await award(db, owner.authUid, qrToken, { visit: "v-a" });
    const b = await award(db, owner.authUid, qrToken, { visit: "v-b" });
    const key = randomUUID();
    await reverse(db, owner.authUid, a.transaction_id, "Greșeală", key);
    await expect(reverse(db, owner.authUid, b.transaction_id, "Greșeală", key)).rejects.toThrow(/idempotency_key_reused/);
  });

  it("keeps the ledger append-only: the original row is unchanged and the owner cannot edit or delete rows", async () => {
    const { owner } = await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const { transaction_id } = await award(db, owner.authUid, qrToken);
    const before = (await db.pool.query("select * from public.stamp_transactions where id = $1", [transaction_id])).rows[0];
    await reverse(db, owner.authUid, transaction_id, "Greșeală");
    const after = (await db.pool.query("select * from public.stamp_transactions where id = $1", [transaction_id])).rows[0];
    expect(after).toEqual(before);
    await expect(asUser(db, owner.authUid, "update public.stamp_transactions set delta = 5 where id = $1", [transaction_id])).rejects.toThrow(
      /permission denied/,
    );
    await expect(asUser(db, owner.authUid, "delete from public.stamp_transactions where id = $1", [transaction_id])).rejects.toThrow(
      /permission denied/,
    );
    const audit = await db.pool.query("select metadata from public.audit_logs where action = 'stamp.reverse'");
    expect(audit.rows[0].metadata).toMatchObject({ reverses: transaction_id, delta: -1, reason: "Greșeală" });
  });
});
