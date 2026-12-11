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
  lockWaiters,
  openTx,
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
    expect(await find(staff.authUid, "+40799999999")).toEqual({ error: "lookup_rate_limited" }); // migration 1200: returned, not raised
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

  // Migration 1200: these refusals come back as { error } (only the code), so the lookup row is kept and counted.
  it("keeps and counts the lookup of a replaced or blocked card or a blocked customer, shows only the code, and is refused to customers", async () => {
    const staff = await createEmployee(db);
    const replaced = await createRegisteredCustomer(db);
    const blockedCard = await createRegisteredCustomer(db);
    const blockedCustomer = await createRegisteredCustomer(db);
    await db.pool.query("update public.loyalty_cards set status = 'replaced' where id = $1", [replaced.cardId]);
    await db.pool.query("update public.loyalty_cards set status = 'blocked' where id = $1", [blockedCard.cardId]);
    await db.pool.query("update public.customers set status = 'blocked' where id = $1", [blockedCustomer.customerId]); // card stays active
    await db.pool.query(
      `insert into public.audit_logs (actor_employee_id, action, target_table)
       select $1, 'customer.lookup', 'customers' from generate_series(1, 27)`,
      [staff.employeeId],
    );
    expect(await find(staff.authUid, replaced.phone!)).toEqual({ error: "card_not_active" });
    expect(await find(staff.authUid, blockedCard.phone!)).toEqual({ error: "card_not_active" });
    expect(await find(staff.authUid, blockedCustomer.phone!)).toEqual({ error: "customer_not_active" });
    const { rows } = await db.pool.query(
      "select target_id, metadata from public.audit_logs where action = 'customer.lookup' and target_id is not null order by target_id",
    );
    const ids = [replaced.customerId, blockedCard.customerId, blockedCustomer.customerId].sort();
    expect(rows).toEqual(ids.map((id) => ({ target_id: id, metadata: { found: true } })));
    expect(await find(staff.authUid, replaced.phone!)).toEqual({ error: "lookup_rate_limited" }); // 27 + 3 = 30
    const stranger = await createRegisteredCustomer(db);
    await expect(find(stranger.authUid, stranger.phone!)).rejects.toThrow(/not_authorized/);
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

  // Migration 1200: after the lookup, a refusal comes back as { error } instead of an exception, so the
  // lookup stays in the audit log and counts toward the limit (an exception would roll it back).
  it("applies the same rules: draft program, minimum receipt, blocked customer, unknown number", async () => {
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    expect(await byPhone(staff.authUid, a.phone!)).toEqual({ error: "program_not_active" });
    await createActiveProgram(db, { min_receipt_amount: 20 });
    expect(await byPhone(staff.authUid, a.phone!, randomUUID(), 10)).toEqual({ error: "receipt_below_minimum" });
    expect((await byPhone(staff.authUid, a.phone!, randomUUID(), 25)).balance).toBe(1);
    expect(await byPhone(staff.authUid, "+40799999999")).toEqual({ error: "card_not_found" });
    await db.pool.query("update public.customers set status = 'blocked' where id = $1", [a.customerId]);
    expect(await byPhone(staff.authUid, a.phone!)).toEqual({ error: "customer_not_active" });
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [a.cardId])).toBe(1);
  });

  it("audits every attempt as a lookup without the number, including refusals and unknown numbers", async () => {
    await createActiveProgram(db, { min_receipt_amount: 50 });
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await byPhone(staff.authUid, a.phone!, randomUUID(), 0);
    await byPhone(staff.authUid, "+40799999999");
    await byPhone(staff.authUid, a.phone!, randomUUID(), 60);
    const { rows } = await db.pool.query(
      "select actor_employee_id, target_id, metadata from public.audit_logs where action = 'customer.lookup' order by created_at",
    );
    expect(rows).toEqual([
      { actor_employee_id: staff.employeeId, target_id: a.customerId, metadata: { found: true, via: "award_by_phone" } },
      { actor_employee_id: staff.employeeId, target_id: null, metadata: { found: false, via: "award_by_phone" } },
      { actor_employee_id: staff.employeeId, target_id: a.customerId, metadata: { found: true, via: "award_by_phone" } },
    ]);
    expect(JSON.stringify(rows)).not.toContain("799999999");
    expect(await count(db, "select 1 from public.audit_logs where action = 'stamp.award_without_qr'")).toBe(1);
  });

  it("rejects malformed numbers and a missing key before any lookup", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    await expect(byPhone(staff.authUid, "0722123456")).rejects.toThrow(/invalid_phone/);
    await expect(byPhone(staff.authUid, "")).rejects.toThrow(/invalid_phone/);
    await expect(
      asUser(db, staff.authUid, "select public.award_stamp_by_phone('+40799999999', null, null)"),
    ).rejects.toThrow(/idempotency_key_required/);
    expect(await count(db, "select 1 from public.audit_logs where action = 'customer.lookup'")).toBe(0);
  });

  it("shares the limit of 30 lookups in 10 minutes with staff_find_customer, per employee", async () => {
    await createActiveProgram(db, { min_receipt_amount: 50 });
    const staff = await createEmployee(db);
    const other = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    for (let i = 0; i < 15; i++) await find(staff.authUid, "+40799999999");
    for (let i = 0; i < 15; i++) expect(await byPhone(staff.authUid, a.phone!, randomUUID(), 0)).toEqual({ error: "receipt_below_minimum" });
    expect(await byPhone(staff.authUid, a.phone!, randomUUID(), 60)).toEqual({ error: "lookup_rate_limited" });
    expect(await find(staff.authUid, a.phone!)).toEqual({ error: "lookup_rate_limited" });
    expect((await byPhone(other.authUid, a.phone!, randomUUID(), 60)).balance).toBe(1);
    expect(await count(db, "select 1 from public.stamp_transactions where card_id = $1", [a.cardId])).toBe(1);
  });

  it("counts only the last 10 minutes", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await db.pool.query(
      `insert into public.audit_logs (actor_employee_id, action, target_table, created_at)
       select $1, 'customer.lookup', 'customers', now() - interval '11 minutes' from generate_series(1, 30)`,
      [staff.employeeId],
    );
    expect((await byPhone(staff.authUid, a.phone!)).balance).toBe(1);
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

describe("phone lookups under simultaneous requests and failures (migration 1200)", () => {
  const BY_PHONE = "select public.award_stamp_by_phone($1, $2, $3) as r";
  const FIND = "select public.staff_find_customer($1) as r";
  const useLookups = (employeeId: string, n: number) =>
    db.pool.query(
      `insert into public.audit_logs (actor_employee_id, action, target_table)
       select $1, 'customer.lookup', 'customers' from generate_series(1, $2)`,
      [employeeId, n],
    );
  const lookupsBy = (employeeId: string) =>
    count(db, "select 1 from public.audit_logs where action = 'customer.lookup' and actor_employee_id = $1", [employeeId]);
  const actionsBy = (employeeId: string) =>
    db.pool
      .query("select action from public.audit_logs where actor_employee_id = $1 order by action", [employeeId])
      .then((r) => r.rows.map((row) => row.action as string));
  const ledger = (cardId: string) =>
    db.pool
      .query("select type from public.stamp_transactions where card_id = $1 order by type", [cardId])
      .then((r) => r.rows.map((row) => row.type as string));

  it("from 29 used, makes an employee's simultaneous calls wait for the first, then refuses them: 30 counted, one refused row", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await useLookups(staff.employeeId, 29);
    const first = await openTx(db, staff.authUid);
    expect((await first.query(BY_PHONE, [a.phone, randomUUID(), null])).rows[0].r).toMatchObject({ stamps_awarded: 1 });
    const firstPid = (await first.query("select pg_backend_pid() as pid")).rows[0].pid as number;
    const others = await Promise.all([openTx(db, staff.authUid), openTx(db, staff.authUid), openTx(db, staff.authUid)]);
    // Each commits as soon as its call returns, as PostgREST does: a refusal no longer aborts the
    // transaction, so the lock is released at commit.
    const run = (tx: (typeof others)[number], sql: string, params: unknown[]) =>
      tx.query(sql, params).then(async (r) => (await tx.commit(), r.rows[0].r));
    const calls = [
      run(others[0], FIND, ["+40799999999"]),
      run(others[1], BY_PHONE, [a.phone, randomUUID(), null]),
      run(others[2], FIND, [a.phone]),
    ];
    await lockWaiters(db, 3, { blockedBy: firstPid }); // all three wait for the first call's lock
    await first.commit();
    expect(await Promise.all(calls)).toEqual(Array(3).fill({ error: "lookup_rate_limited" }));
    expect(await lookupsBy(staff.employeeId)).toBe(30);
    expect(await count(db, "select 1 from public.audit_logs where action = 'customer.lookup_rate_limited'")).toBe(1);
    expect(await ledger(a.cardId)).toEqual(["earn"]);
  });

  it("from 29 used, lets one call of a burst of 8 simultaneous requests through and refuses 7", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await useLookups(staff.employeeId, 29);
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        i % 2 ? asUser(db, staff.authUid, FIND, ["+40799999999"]) : asUser(db, staff.authUid, BY_PHONE, [a.phone, randomUUID(), null]),
      ),
    );
    const outcomes = results.map((r) =>
      r.status === "fulfilled" ? (((r.value[0] as { r: { error?: string } | null }).r?.error) ?? "passed") : (r.reason as Error).message,
    );
    expect(outcomes.sort()).toEqual([...Array<string>(7).fill("lookup_rate_limited"), "passed"]);
    expect(await lookupsBy(staff.employeeId)).toBe(30);
  });

  it("records refused calls under their own action, at most once a minute per employee, and never counts them", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    await useLookups(staff.employeeId, 30);
    for (let i = 0; i < 3; i++) expect((await asUser(db, staff.authUid, FIND, [a.phone]))[0].r).toEqual({ error: "lookup_rate_limited" });
    expect((await asUser(db, staff.authUid, BY_PHONE, [a.phone, randomUUID(), null]))[0].r).toEqual({ error: "lookup_rate_limited" });
    const { rows } = await db.pool.query(
      "select target_id, metadata from public.audit_logs where action = 'customer.lookup_rate_limited' and actor_employee_id = $1",
      [staff.employeeId],
    );
    expect(rows).toEqual([{ target_id: null, metadata: {} }]); // no customer looked up, nothing about the number
    expect(await lookupsBy(staff.employeeId)).toBe(30);
    expect(await ledger(a.cardId)).toEqual([]);

    // A refused row older than a minute: the next refusal is recorded again.
    const later = await createEmployee(db);
    await db.pool.query(
      `insert into public.audit_logs (actor_employee_id, action, target_table, created_at)
       select $1::uuid, 'customer.lookup', 'customers', now() - interval '9 minutes' from generate_series(1, 30)
       union all select $1::uuid, 'customer.lookup_rate_limited', 'customers', now() - interval '2 minutes'`,
      [later.employeeId],
    );
    expect((await asUser(db, later.authUid, FIND, ["+40799999999"]))[0].r).toEqual({ error: "lookup_rate_limited" });
    expect(await count(db, "select 1 from public.audit_logs where action = 'customer.lookup_rate_limited' and actor_employee_id = $1", [later.employeeId])).toBe(2);

    // Refused rows inside the window do not count: 40 of them and no lookup still leave the employee free.
    const busy = await createEmployee(db);
    await db.pool.query(
      `insert into public.audit_logs (actor_employee_id, action, target_table, created_at)
       select $1, 'customer.lookup_rate_limited', 'customers', now() - make_interval(secs => g * 10) from generate_series(1, 40) g`,
      [busy.employeeId],
    );
    expect((await asUser(db, busy.authUid, FIND, ["+40799999999"]))[0].r).toBeNull();
    expect(await lookupsBy(busy.employeeId)).toBe(1);
  });

  it("makes no employee wait for another employee's lookups", async () => {
    await createActiveProgram(db);
    const ana = await createEmployee(db);
    const ion = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    const open = await openTx(db, ana.authUid);
    await open.query(FIND, [a.phone]);
    const anaPid = (await open.query("select pg_backend_pid() as pid")).rows[0].pid as number;
    // Ion's two calls finish while Ana's transaction is open. Checked until they do: a call waiting for Ana's lock
    // fails the test at once, a slow machine only means more rounds (Ion's calls may wait for each other).
    let settled = false;
    const calls = Promise.all([
      asUser(db, ion.authUid, FIND, [a.phone]),
      asUser(db, ion.authUid, BY_PHONE, [a.phone, randomUUID(), null]),
    ]).finally(() => (settled = true));
    try {
      while (!settled) {
        expect(await count(db, "select 1 from pg_stat_activity where datname = current_database() and $1 = any(pg_blocking_pids(pid))", [anaPid])).toBe(0);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    } finally {
      await open.commit();
    }
    await calls;
  });

  it("keeps the lookup row and writes no partial stamp when award_stamp fails with a numeric overflow", async () => {
    const { programId } = await createActiveProgram(db, { min_receipt_amount: 20, stamp_inactivity_expiry_days: 30 });
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    // Expired stamps: award_stamp writes an expiry row before the stamp, so a partial write would show here.
    await insertTx(db, a.cardId, programId, "earn", 2, new Date(Date.now() - 60 * 86_400_000));
    expect(await byPhone(staff.authUid, a.phone!, randomUUID(), 1e12)).toEqual({ error: "stamp_failed" });
    expect(await ledger(a.cardId)).toEqual(["earn"]);
    expect(await actionsBy(staff.employeeId)).toEqual(["customer.lookup"]);
    expect((await byPhone(staff.authUid, a.phone!, randomUUID(), 25)).balance).toBe(1);
    expect(await ledger(a.cardId)).toEqual(["earn", "earn", "expiry"]);
  });

  it("keeps the lookup row when a constraint fails inside award_stamp (negative receipt, no minimum set)", async () => {
    await createActiveProgram(db);
    const staff = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    expect(await byPhone(staff.authUid, a.phone!, randomUUID(), -1)).toEqual({ error: "stamp_failed" });
    expect(await ledger(a.cardId)).toEqual([]);
    expect(await actionsBy(staff.employeeId)).toEqual(["customer.lookup"]);
  });

  it("keeps the lookup row when a key is reused: in turn (idempotency_key_reused) or at the same moment (stamp_failed)", async () => {
    await createActiveProgram(db);
    const ana = await createEmployee(db);
    const ion = await createEmployee(db);
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db);
    const c = await createRegisteredCustomer(db);
    const key = randomUUID();
    await byPhone(ana.authUid, a.phone!, key);
    expect(await byPhone(ana.authUid, b.phone!, key)).toEqual({ error: "idempotency_key_reused" });

    // One new key sent by two employees for two customers at once: the second insert hits the unique index.
    const shared = randomUUID();
    const first = await openTx(db, ana.authUid);
    await first.query(BY_PHONE, [b.phone, shared, null]);
    const second = await openTx(db, ion.authUid);
    const call = second.query(BY_PHONE, [c.phone, shared, null]).then((r) => r.rows[0].r);
    await lockWaiters(db, 1);
    await first.commit();
    expect(await call).toEqual({ error: "stamp_failed" });
    await second.commit();

    expect(await lookupsBy(ana.employeeId)).toBe(3);
    expect(await lookupsBy(ion.employeeId)).toBe(1);
    expect(await ledger(a.cardId)).toEqual(["earn"]);
    expect(await ledger(b.cardId)).toEqual(["earn"]);
    expect(await ledger(c.cardId)).toEqual([]);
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
