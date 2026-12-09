/**
 * DATABASE tests (real PostgreSQL 17 + Supabase stub) for migration 1200: staff no longer read
 * customer data from the tables. Everything the counter needs comes from the staff functions
 * (masked name, last 3 digits, balance); the owner keeps direct read access; customers keep theirs.
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  asUser,
  award,
  createActiveProgram,
  createEmployee,
  createRegisteredCustomer,
  freshDb,
  insertTx,
  redeem,
  type Db,
} from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

/** One customer with an email, a stamp, a redemption and a referral, so every table has a row. */
async function seed() {
  const { programId, rewardId, owner } = await createActiveProgram(db, { required_stamps: 1 });
  const staff = await createEmployee(db, "staff");
  const a = await createRegisteredCustomer(db);
  const b = await createRegisteredCustomer(db);
  await db.pool.query("update public.customers set email = 'maria@example.com' where id = $1", [a.customerId]);
  await insertTx(db, a.cardId, programId, "earn", 2);
  await redeem(db, staff.authUid, a.qrToken, rewardId);
  await db.pool.query("insert into public.referrals (referrer_customer_id, referred_customer_id) values ($1, $2)", [a.customerId, b.customerId]);
  return { owner, staff, a, b };
}

const CUSTOMER_TABLES = [
  "select full_name, phone_e164, email from public.customers",
  "select id, customer_id, status from public.loyalty_cards",
  "select employee_id, receipt_amount, idempotency_key from public.stamp_transactions",
  "select card_id, employee_id from public.reward_redemptions",
  "select referrer_customer_id, referred_customer_id from public.referrals",
];

describe("staff (active employee, role staff)", () => {
  it("read no customer, card, ledger, redemption or referral row directly", async () => {
    const { staff } = await seed();
    for (const sql of CUSTOMER_TABLES) expect(await asUser(db, staff.authUid, sql), sql).toEqual([]);
  });

  it("see only their own employee row", async () => {
    const { staff, owner } = await seed();
    const rows = await asUser<{ id: string }>(db, staff.authUid, "select id, display_name, role from public.employees");
    expect(rows.map((r) => r.id)).toEqual([staff.employeeId]);
    expect(rows).not.toContainEqual(expect.objectContaining({ id: owner.employeeId }));
  });

  it("still read the program, rewards and offers the dashboard header needs", async () => {
    const { staff } = await seed();
    expect(await asUser(db, staff.authUid, "select status from public.loyalty_programs")).toEqual([{ status: "active" }]);
    expect(await asUser(db, staff.authUid, "select id from public.rewards")).toHaveLength(1);
    await expect(asUser(db, staff.authUid, "select id from public.offers")).resolves.toEqual([]);
  });

  it("keep every counter function working, with the right balance", async () => {
    const { staff, a } = await seed();
    const preview = await asUser<{ r: { balance: number; customer: { label: string } } }>(
      db, staff.authUid, "select public.staff_card_preview($1) as r", [a.qrToken],
    );
    expect(preview[0].r).toMatchObject({ balance: 1, customer: { label: "Client T." } });
    expect((await award(db, staff.authUid, a.qrToken)).balance).toBe(2);
    const found = await asUser<{ r: { balance: number } }>(db, staff.authUid, "select public.staff_find_customer($1) as r", [a.phone]);
    expect(found[0].r.balance).toBe(2);
    const recent = await asUser<{ r: unknown[] }>(db, staff.authUid, "select public.staff_recent_operations(30) as r");
    expect(recent[0].r.length).toBeGreaterThanOrEqual(2);
  });

  it("lose even their own row once disabled", async () => {
    const { staff } = await seed();
    await db.pool.query("update public.employees set status = 'disabled' where id = $1", [staff.employeeId]);
    expect(await asUser(db, staff.authUid, "select id from public.employees")).toEqual([]);
  });
});

describe("the owner (active employee, role admin)", () => {
  it("keeps direct read access to customers, cards (without the QR token), ledger, redemptions, referrals and all employees", async () => {
    const { owner, staff } = await seed();
    expect(await asUser(db, owner.authUid, CUSTOMER_TABLES[0])).toContainEqual(expect.objectContaining({ email: "maria@example.com" }));
    for (const sql of CUSTOMER_TABLES.slice(1)) expect((await asUser(db, owner.authUid, sql)).length, sql).toBeGreaterThan(0);
    const ids = (await asUser<{ id: string }>(db, owner.authUid, "select id from public.employees")).map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([owner.employeeId, staff.employeeId]));
    await expect(asUser(db, owner.authUid, "select qr_token from public.loyalty_cards")).rejects.toThrow(/permission denied/);
  });

  it("loses that access once disabled", async () => {
    const { owner } = await seed();
    await db.pool.query("update public.employees set status = 'disabled' where id = $1", [owner.employeeId]);
    for (const sql of CUSTOMER_TABLES) expect(await asUser(db, owner.authUid, sql), sql).toEqual([]);
  });
});

describe("customers", () => {
  it("still read their own profile and consents, and nobody else's", async () => {
    const { a, b } = await seed();
    const own = await asUser<{ id: string }>(db, a.authUid, "select id from public.customers");
    expect(own.map((r) => r.id)).toEqual([a.customerId]);
    expect((await asUser(db, a.authUid, "select purpose from public.consents")).length).toBeGreaterThan(0);
    expect(await asUser(db, b.authUid, "select id from public.customers where id = $1", [a.customerId])).toEqual([]);
    expect(await asUser(db, a.authUid, "select id from public.employees")).toEqual([]);
    const card = await asUser<{ r: { balance: number } }>(db, a.authUid, "select public.get_my_card() as r");
    expect(card[0].r.balance).toBe(1);
  });

  it("are not employees: a random signed-in account sees nothing", async () => {
    await seed();
    const stranger = randomUUID();
    for (const sql of CUSTOMER_TABLES) expect(await asUser(db, stranger, sql), sql).toEqual([]);
  });
});
