/**
 * DATABASE tests (real PostgreSQL 17 + Supabase stub) for the staff dashboard API (migration 800).
 * The ledger rules themselves (duplicates, concurrency, minimum receipt, double redemption) are
 * covered in award-stamp.test.ts and redeem-reverse.test.ts; here: what staff can see and do.
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  asUser,
  award,
  count,
  createActiveProgram,
  createEmployee,
  createRegisteredCustomer,
  createReward,
  freshDb,
  insertTx,
  type Db,
} from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

type Summary = {
  customer: { label: string; phone_hint: string };
  card: { number: string };
  balance: number;
  program: { status: string; stamp_threshold: number | null; min_receipt_amount: string | null } | null;
  rewards: { id: string; name: string; required_stamps: number; available: boolean }[];
};
const preview = (uid: string, token: string) =>
  asUser<{ r: Summary }>(db, uid, "select public.staff_card_preview($1) as r", [token]).then((r) => r[0].r);
const find = (uid: string, phone: string) =>
  asUser<{ r: Summary | null }>(db, uid, "select public.staff_find_customer($1) as r", [phone]).then((r) => r[0].r);
const byPhone = (uid: string, phone: string, key = randomUUID(), receipt: number | null = null) =>
  asUser<{ r: Record<string, unknown> }>(db, uid, "select public.award_stamp_by_phone($1, $2, $3) as r", [phone, key, receipt]).then(
    (r) => r[0].r,
  );
const recent = (uid: string) =>
  asUser<{ r: Record<string, unknown>[] }>(db, uid, "select public.staff_recent_operations(30) as r").then((r) => r[0].r);

async function nameCustomer(customerId: string, name: string) {
  await db.pool.query("update public.customers set full_name = $2 where id = $1", [customerId, name]);
}

describe("staff_card_preview (after a scan or a typed code)", () => {
  it("shows first name + initial, the last 3 phone digits, card number, balance, rules and rewards; awards nothing", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { stamp_threshold: 8, required_stamps: 3 });
    await createReward(db, programId, { required_stamps: 10 });
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await nameCustomer(a.customerId, "Maria  Elena Ionescu");
    await insertTx(db, a.cardId, programId, "earn", 4);

    const p = await preview(staff.authUid, a.qrToken);
    expect(p.customer).toEqual({ label: "Maria I.", phone_hint: `••• ${a.phone!.slice(-3)}` });
    expect(p.card.number).toBe(a.cardId.replaceAll("-", "").slice(0, 8).toUpperCase());
    expect(p.balance).toBe(4);
    expect(p.program).toMatchObject({ status: "active", stamp_threshold: 8, min_receipt_amount: null });
    expect(p.rewards.map((r) => [r.required_stamps, r.available])).toEqual([
      [3, true],
      [10, false],
    ]);
    expect(p.rewards[0].id).toBe(rewardId);
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [a.cardId])).toBe(1);

    const text = JSON.stringify(p);
    for (const secret of [a.qrToken, a.customerId, a.cardId, a.phone!, a.authUid]) expect(text).not.toContain(secret);
  });

  it("keeps Romanian diacritics in the label", async () => {
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await nameCustomer(a.customerId, "Ștefan Țiriac");
    expect((await preview(staff.authUid, a.qrToken)).customer.label).toBe("Ștefan Ț.");
    await nameCustomer(a.customerId, "Ioana");
    expect((await preview(staff.authUid, a.qrToken)).customer.label).toBe("Ioana");
  });

  it("shows no program while the program is still a draft, and unavailable rewards while it is paused", async () => {
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await db.pool.query("insert into public.loyalty_programs (name) values ('Draft')");
    expect(await preview(staff.authUid, a.qrToken)).toMatchObject({ program: null, rewards: [] });

    const { programId } = await createActiveProgram(db, { required_stamps: 1 });
    await insertTx(db, a.cardId, programId, "earn", 5);
    await db.pool.query("update public.loyalty_programs set status = 'paused' where id = $1", [programId]);
    const p = await preview(staff.authUid, a.qrToken);
    expect(p.program?.status).toBe("paused");
    expect(p.rewards.every((r) => !r.available)).toBe(true);
  });

  it("refuses unknown and rotated tokens alike, blocked or replaced cards, and blocked customers", async () => {
    const staff = await createEmployee(db);
    const admin = await createEmployee(db, "admin");
    const a = await createRegisteredCustomer(db);
    await expect(preview(staff.authUid, "0".repeat(64))).rejects.toThrow(/card_not_found/);

    await asUser(db, admin.authUid, "select public.rotate_card_qr_token($1)", [a.cardId]);
    await expect(preview(staff.authUid, a.qrToken)).rejects.toThrow(/card_not_found/);
    const { rows } = await db.pool.query("select qr_token from public.loyalty_cards where id = $1", [a.cardId]);
    await expect(preview(staff.authUid, rows[0].qr_token)).resolves.toBeTruthy();

    for (const status of ["blocked", "replaced"]) {
      await db.pool.query("update public.loyalty_cards set status = $2 where id = $1", [a.cardId, status]);
      await expect(preview(staff.authUid, rows[0].qr_token)).rejects.toThrow(/card_not_active/);
    }
    const b = await createRegisteredCustomer(db);
    await db.pool.query("update public.customers set status = 'blocked' where id = $1", [b.customerId]);
    await expect(preview(staff.authUid, b.qrToken)).rejects.toThrow(/customer_not_active/);
  });

  it("is refused to customers, disabled employees and anonymous visitors", async () => {
    const a = await createRegisteredCustomer(db);
    const disabled = await createEmployee(db, "staff", "disabled");
    await expect(preview(a.authUid, a.qrToken)).rejects.toThrow(/not_authorized/);
    await expect(preview(disabled.authUid, a.qrToken)).rejects.toThrow(/not_authorized/);
    await expect(asUser(db, null, "select public.staff_card_preview('x')")).rejects.toThrow(/permission denied/);
  });
});

describe("staff_find_customer (lookup by phone)", () => {
  it("returns the same minimal summary, null for an unknown number, and audits every lookup without the number", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    expect((await find(staff.authUid, a.phone!))?.customer.label).toBe("Client T.");
    expect(await find(staff.authUid, "+40799999999")).toBeNull();

    const { rows } = await db.pool.query("select target_id, metadata from public.audit_logs where action = 'customer.lookup' order by created_at");
    expect(rows).toEqual([
      { target_id: a.customerId, metadata: { found: true } },
      { target_id: null, metadata: { found: false } },
    ]);
    expect(JSON.stringify(rows)).not.toContain("799999999");
  });

  it("rejects malformed numbers and limits an employee to 30 lookups in 10 minutes", async () => {
    const staff = await createEmployee(db);
    const other = await createEmployee(db);
    await expect(find(staff.authUid, "0722123456")).rejects.toThrow(/invalid_phone/);
    await db.pool.query(
      `insert into public.audit_logs (actor_employee_id, action, target_table)
       select $1, 'customer.lookup', 'customers' from generate_series(1, 30)`,
      [staff.employeeId],
    );
    await expect(find(staff.authUid, "+40799999999")).rejects.toThrow(/lookup_rate_limited/);
    await expect(find(other.authUid, "+40799999999")).resolves.toBeNull();
  });

  it("counts only the last 10 minutes", async () => {
    const staff = await createEmployee(db);
    await db.pool.query(
      `insert into public.audit_logs (actor_employee_id, action, target_table, created_at)
       select $1, 'customer.lookup', 'customers', now() - interval '11 minutes' from generate_series(1, 30)`,
      [staff.employeeId],
    );
    await expect(find(staff.authUid, "+40799999999")).resolves.toBeNull();
  });

  it("says when the customer is blocked or has no active card, and is refused to customers", async () => {
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await db.pool.query("update public.loyalty_cards set status = 'blocked' where id = $1", [a.cardId]);
    await expect(find(staff.authUid, a.phone!)).rejects.toThrow(/card_not_active/);
    await db.pool.query("update public.customers set status = 'blocked' where id = $1", [a.customerId]);
    await expect(find(staff.authUid, a.phone!)).rejects.toThrow(/customer_not_active/);
    const b = await createRegisteredCustomer(db);
    await expect(find(b.authUid, b.phone!)).rejects.toThrow(/not_authorized/);
  });
});

describe("award_stamp_by_phone (owner decision: a stamp without the QR)", () => {
  it("awards through award_stamp, marks the stamp as given without the QR, and returns no internal id", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    const result = await byPhone(staff.authUid, a.phone!);
    expect(result).toEqual({ stamps_awarded: 1, balance: 1, duplicate: false });
    const { rows } = await db.pool.query("select employee_id from public.stamp_transactions where card_id = $1", [a.cardId]);
    expect(rows).toEqual([{ employee_id: staff.employeeId }]);
    expect(await count(db, "select 1 from public.audit_logs where action = 'stamp.award_without_qr'")).toBe(1);
  });

  it("applies the same rules: draft program, minimum receipt, blocked customer, unknown number", async () => {
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await expect(byPhone(staff.authUid, a.phone!)).rejects.toThrow(/program_not_active/);
    await createActiveProgram(db, { min_receipt_amount: 20 });
    await expect(byPhone(staff.authUid, a.phone!, randomUUID(), 10)).rejects.toThrow(/receipt_below_minimum/);
    expect((await byPhone(staff.authUid, a.phone!, randomUUID(), 25)).balance).toBe(1);
    await expect(byPhone(staff.authUid, "+40799999999")).rejects.toThrow(/card_not_found/);
    await db.pool.query("update public.customers set status = 'blocked' where id = $1", [a.customerId]);
    await expect(byPhone(staff.authUid, a.phone!)).rejects.toThrow(/customer_not_active/);
  });

  it("awards once for a repeated or concurrent request with the same key", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    const key = randomUUID();
    const [first, second] = await Promise.all([byPhone(staff.authUid, a.phone!, key), byPhone(staff.authUid, a.phone!, key)]);
    expect([first.duplicate, second.duplicate].sort()).toEqual([false, true]);
    expect(await byPhone(staff.authUid, a.phone!, key)).toMatchObject({ duplicate: true, balance: 1 });
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [a.cardId])).toBe(1);
    expect(await count(db, "select 1 from public.audit_logs where action = 'stamp.award_without_qr'")).toBe(1);
  });

  it("is refused to customers and disabled employees", async () => {
    await createActiveProgram(db);
    const a = await createRegisteredCustomer(db);
    const disabled = await createEmployee(db, "staff", "disabled");
    await expect(byPhone(a.authUid, a.phone!)).rejects.toThrow(/not_authorized/);
    await expect(byPhone(disabled.authUid, a.phone!)).rejects.toThrow(/not_authorized/);
  });
});

describe("staff_recent_operations", () => {
  it("lists the location's stamps, redemptions and corrections with who did them, without ids, tokens or phones", async () => {
    const { rewardId } = await createActiveProgram(db, { required_stamps: 1 });
    const ana = await createEmployee(db, "staff");
    const owner = await createEmployee(db, "admin");
    await db.pool.query("update public.employees set display_name = 'Ana' where id = $1", [ana.employeeId]);
    const a = await createRegisteredCustomer(db);
    await nameCustomer(a.customerId, "Maria Ionescu");

    await award(db, ana.authUid, a.qrToken);
    await byPhone(owner.authUid, a.phone!);
    const redeemed = await asUser<{ r: { redemption_id: string } }>(db, ana.authUid, "select public.redeem_reward($1, $2, gen_random_uuid()) as r", [
      a.qrToken,
      rewardId,
    ]);
    const { rows } = await db.pool.query("select id from public.stamp_transactions where card_id = $1 and type = 'earn' order by created_at limit 1", [
      a.cardId,
    ]);
    await asUser(db, owner.authUid, "select public.reverse_stamp_transaction($1, 'greșeală', gen_random_uuid())", [rows[0].id]);

    const ops = await recent(ana.authUid);
    expect(ops.map((o) => [o.type, o.delta, o.customer, o.reward, o.reversed, o.without_qr])).toEqual([
      ["reversal", -1, "Maria I.", null, false, false],
      ["redemption", -1, "Maria I.", "Test reward", false, false],
      ["earn", 1, "Maria I.", null, false, true],
      ["earn", 1, "Maria I.", null, true, false],
    ]);
    expect(ops.map((o) => o.employee)).toContain("Ana");
    const text = JSON.stringify(ops);
    for (const secret of [a.qrToken, a.customerId, a.cardId, a.phone!, redeemed[0].r.redemption_id, rows[0].id]) {
      expect(text).not.toContain(secret);
    }
  });

  it("is refused to customers and disabled employees", async () => {
    const a = await createRegisteredCustomer(db);
    const disabled = await createEmployee(db, "staff", "disabled");
    await expect(recent(a.authUid)).rejects.toThrow(/not_authorized/);
    await expect(recent(disabled.authUid)).rejects.toThrow(/not_authorized/);
  });
});
