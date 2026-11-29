/**
 * DATABASE tests (real PostgreSQL 17 + Supabase stub) for the owner dashboard API (migration 900).
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  asUser,
  award,
  count,
  createActiveProgram,
  createEmployee,
  createPhoneUser,
  createRegisteredCustomer,
  createReward,
  freshDb,
  openTx,
  redeem,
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

type Program = { id: string; status: string; stamp_threshold: number | null; updated_at: string; approved_by: string | null; active_rewards: number };
const call = <T>(uid: string | null, sql: string, params: unknown[] = []) => asUser<{ r: T }>(db, uid, sql, params).then((r) => r[0].r);
const saveProgram = (uid: string, o: { name?: string; threshold?: number | null; receipt?: number | null; expiry?: number | null; minutes?: number | null; bonus?: number | null; expected?: string | null } = {}) =>
  call<Program>(uid, "select public.admin_save_program($1, $2, $3, $4, $5, $6, $7) as r", [
    o.name ?? "Amici di Cannoleria",
    o.threshold === undefined ? null : o.threshold,
    o.receipt ?? null,
    o.expiry ?? null,
    o.minutes ?? null,
    o.bonus ?? null,
    o.expected ?? null,
  ]);
const setStatus = (uid: string, action: string, expected: string | null) =>
  call<Program>(uid, "select public.admin_set_program_status($1, $2) as r", [action, expected]);
const saveReward = (uid: string, o: { id?: string | null; name?: string; stamps?: number; from?: string | null; until?: string | null } = {}) =>
  call<string>(uid, "select public.admin_save_reward($1, $2, $3, $4, $5, $6) as r", [
    o.id ?? null,
    o.name ?? "Recompensă test",
    "descriere",
    o.stamps ?? 5,
    o.from ?? null,
    o.until ?? null,
  ]);

const ADMIN_FUNCTIONS: [string, unknown[]][] = [
  ["select public.admin_get_program()", []],
  ["select public.admin_save_program('x', null, null, null, null, null, null)", []],
  ["select public.admin_set_program_status('pause', now())", []],
  ["select public.admin_save_reward(null, 'x', null, 1, null, null)", []],
  ["select public.admin_set_reward_active(gen_random_uuid(), false)", []],
  ["select public.admin_list_rewards()", []],
  ["select public.admin_list_redemptions(10)", []],
  ["select public.admin_list_employees()", []],
  ["select public.admin_provision_employee('a@b.ro', 'A', 'staff')", []],
  ["select public.admin_set_employee_status(gen_random_uuid(), 'disabled')", []],
  ["select public.admin_list_customers(null, null, 10, 0)", []],
  ["select public.admin_customer_detail(gen_random_uuid())", []],
  ["select public.admin_overview()", []],
  ["select public.admin_analytics(current_date, current_date)", []],
];

describe("authorization", () => {
  it("refuses staff, disabled owners and customers in every admin function, and anonymous visitors outright", async () => {
    const staff = await createEmployee(db, "staff");
    const disabled = await createEmployee(db, "admin", "disabled");
    const customer = await createRegisteredCustomer(db);
    for (const [sql] of ADMIN_FUNCTIONS) {
      for (const uid of [staff.authUid, disabled.authUid, customer.authUid]) {
        await expect(asUser(db, uid, sql), `${sql} as ${uid}`).rejects.toThrow(/not_authorized/);
      }
      await expect(asUser(db, null, sql), sql).rejects.toThrow(/permission denied/);
    }
  });

  it("still gives API roles no direct write access to configuration tables", async () => {
    const owner = await createEmployee(db, "admin");
    for (const sql of [
      "insert into public.loyalty_programs (name) values ('x')",
      "update public.rewards set required_stamps = 1",
      "update public.employees set role = 'admin'",
    ]) {
      await expect(asUser(db, owner.authUid, sql)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("loyalty program", () => {
  it("creates a draft with the owner's values, rejects invalid ones, and never activates by itself", async () => {
    const owner = await createEmployee(db, "admin");
    const draft = await saveProgram(owner.authUid, { threshold: null });
    expect(draft).toMatchObject({ status: "draft", stamp_threshold: null, active_rewards: 0 });

    for (const bad of [{ name: " " }, { threshold: 0 }, { threshold: 101 }, { receipt: -1 }, { expiry: 0 }, { minutes: 2000 }, { bonus: 0 }]) {
      await expect(saveProgram(owner.authUid, bad)).rejects.toThrow(/invalid_program/);
    }
    await expect(saveProgram(owner.authUid, { threshold: 5, bonus: 5 })).rejects.toThrow(/signup_bonus_too_large/);

    const saved = await saveProgram(owner.authUid, { threshold: 8, receipt: 20, bonus: 1, expected: draft.updated_at });
    expect(saved).toMatchObject({ status: "draft", stamp_threshold: 8, signup_bonus_stamps: 1, min_receipt_amount: 20 });
    expect(await count(db, "select 1 from public.loyalty_programs")).toBe(1);
    await expect(saveProgram(owner.authUid, { threshold: 9, expected: draft.updated_at })).rejects.toThrow(/stale_program/);
  });

  it("activates only with a threshold and an active reward, records the approver, and audits it", async () => {
    const owner = await createEmployee(db, "admin");
    let p = await saveProgram(owner.authUid, { threshold: null });
    await expect(setStatus(owner.authUid, "approve_and_activate", p.updated_at)).rejects.toThrow(/program_needs_threshold/);
    p = await saveProgram(owner.authUid, { threshold: 6, expected: p.updated_at });
    await expect(setStatus(owner.authUid, "approve_and_activate", p.updated_at)).rejects.toThrow(/program_needs_reward/);
    await saveReward(owner.authUid, { stamps: 6 });
    p = await call<Program>(owner.authUid, "select public.admin_get_program() as r");
    await expect(setStatus(owner.authUid, "approve_and_activate", "2000-01-01T00:00:00Z")).rejects.toThrow(/stale_program/);

    const live = await setStatus(owner.authUid, "approve_and_activate", p.updated_at);
    expect(live).toMatchObject({ status: "active", approved_by: "Test admin" });
    expect(await count(db, "select 1 from public.audit_logs where action = 'program.approved'")).toBe(1);
  });

  it("locks rules while live; pause, back to draft (approval cleared), edit, re-approve", async () => {
    const owner = await createEmployee(db, "admin");
    let p = await saveProgram(owner.authUid, { threshold: 6 });
    await saveReward(owner.authUid);
    p = await setStatus(owner.authUid, "approve_and_activate", (await call<Program>(owner.authUid, "select public.admin_get_program() as r")).updated_at);
    await expect(saveProgram(owner.authUid, { threshold: 7, expected: p.updated_at })).rejects.toThrow(/program_not_draft/);
    await expect(saveReward(owner.authUid)).rejects.toThrow(/program_not_draft/);
    await expect(setStatus(owner.authUid, "to_draft", p.updated_at)).rejects.toThrow(/invalid_transition/);

    p = await setStatus(owner.authUid, "pause", p.updated_at);
    expect(p.status).toBe("paused");
    p = await setStatus(owner.authUid, "to_draft", p.updated_at);
    expect(p).toMatchObject({ status: "draft", approved_by: null });
    p = await saveProgram(owner.authUid, { threshold: 7, expected: p.updated_at });
    p = await setStatus(owner.authUid, "approve_and_activate", p.updated_at);
    expect(p).toMatchObject({ status: "active", stamp_threshold: 7 });
  });
});

describe("rewards", () => {
  it("rejects impossible rewards and keeps a redeemed reward's name and cost", async () => {
    const owner = await createEmployee(db, "admin");
    await expect(saveReward(owner.authUid)).rejects.toThrow(/program_missing/);
    await saveProgram(owner.authUid, { threshold: 5 });
    for (const bad of [{ name: "" }, { stamps: 0 }, { stamps: 1001 }, { from: "2026-12-02T00:00:00Z", until: "2026-12-01T00:00:00Z" }]) {
      await expect(saveReward(owner.authUid, bad)).rejects.toThrow(/invalid_reward/);
    }

    // a redemption exists for this reward (history), then the program is taken back to draft
    const { programId, rewardId } = await createActiveProgram(db, { required_stamps: 1 });
    await db.pool.query("delete from public.loyalty_programs where id <> $1 and status = 'draft'", [programId]);
    const staff = await createEmployee(db, "staff");
    const c = await createRegisteredCustomer(db);
    await award(db, staff.authUid, c.qrToken);
    await redeem(db, staff.authUid, c.qrToken, rewardId);
    await db.pool.query("update public.loyalty_programs set status = 'draft', approved_by = null, approved_at = null where id = $1", [programId]);

    await expect(saveReward(owner.authUid, { id: rewardId, name: "Alt nume", stamps: 1 })).rejects.toThrow(/reward_redeemed_locked/);
    await expect(saveReward(owner.authUid, { id: rewardId, name: "Test reward", stamps: 2 })).rejects.toThrow(/reward_redeemed_locked/);
    await expect(saveReward(owner.authUid, { id: rewardId, name: "Test reward", stamps: 1 })).resolves.toBe(rewardId);
    expect(await count(db, "select 1 from public.reward_redemptions where reward_id = $1", [rewardId])).toBe(1);

    const list = await call<{ id: string; redemptions: number }[]>(owner.authUid, "select public.admin_list_rewards() as r");
    expect(list.find((r) => r.id === rewardId)?.redemptions).toBe(1);

    const log = await call<Record<string, unknown>[]>(owner.authUid, "select public.admin_list_redemptions(10) as r");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ reward: "Test reward", cost: 1, customer: "Client T.", employee: "Test staff", reversed: false });
    expect(JSON.stringify(log)).not.toContain(c.qrToken);
  });

  it("deactivates at any time except the last active reward of a live program; activates only in draft", async () => {
    const { programId, rewardId, owner } = await createActiveProgram(db);
    const set = (id: string, on: boolean) => asUser(db, owner.authUid, "select public.admin_set_reward_active($1, $2)", [id, on]);
    await expect(set(rewardId, false)).rejects.toThrow(/last_active_reward/);
    const second = await createReward(db, programId);
    await expect(set(rewardId, false)).resolves.toBeTruthy();
    await expect(set(rewardId, true)).rejects.toThrow(/program_not_draft/);
    expect(await count(db, "select 1 from public.rewards where id = $1 and is_active", [second])).toBe(1);
  });
});

describe("employees", () => {
  it("links an email Auth account to a role, refusing unknown, phone-only, customer and duplicate accounts", async () => {
    const owner = await createEmployee(db, "admin");
    const provision = (email: string, role = "staff") =>
      call<string>(owner.authUid, "select public.admin_provision_employee($1, $2, $3) as r", [email, "Ana Popescu", role]);

    await expect(provision("nimeni@exemplu.ro")).rejects.toThrow(/auth_user_not_found/);
    await expect(provision("nu-e-email")).rejects.toThrow(/invalid_employee/);
    await expect(provision("ana@exemplu.ro", "manager")).rejects.toThrow(/invalid_employee/);

    const uid = randomUUID();
    await db.pool.query("insert into auth.users (id, email) values ($1, 'Ana@Exemplu.ro')", [uid]);
    const id = await provision("ana@exemplu.ro");
    const { rows } = await db.pool.query("select role, status, auth_user_id from public.employees where id = $1", [id]);
    expect(rows[0]).toEqual({ role: "staff", status: "active", auth_user_id: uid });
    await expect(provision("ana@exemplu.ro")).rejects.toThrow(/already_employee/);
    expect(await count(db, "select 1 from public.audit_logs where action = 'employee.provisioned'")).toBe(1);

    // a customer's account (phone sign-in) never becomes staff, even if it also has an email
    const phone = await createPhoneUser(db);
    await db.pool.query("update auth.users set email = 'client@exemplu.ro' where id = $1", [phone.authUid]);
    await createRegisteredCustomer(db);
    await db.pool.query("insert into public.customers (auth_user_id, full_name, phone_e164) values ($1, 'Client', '+40733111222')", [phone.authUid]);
    await expect(provision("client@exemplu.ro")).rejects.toThrow(/employee_is_customer/);
  });

  it("disables and re-enables staff, with immediate effect; never the owner themself or the last owner", async () => {
    const owner = await createEmployee(db, "admin");
    const staff = await createEmployee(db, "staff");
    await createActiveProgram(db);
    const c = await createRegisteredCustomer(db);
    const setStatus2 = (id: string, s: string, uid = owner.authUid) => asUser(db, uid, "select public.admin_set_employee_status($1, $2)", [id, s]);

    await setStatus2(staff.employeeId, "disabled");
    await expect(award(db, staff.authUid, c.qrToken)).rejects.toThrow(/not_authorized/);
    await setStatus2(staff.employeeId, "active");
    await expect(award(db, staff.authUid, c.qrToken)).resolves.toMatchObject({ duplicate: false });

    await expect(setStatus2(owner.employeeId, "disabled")).rejects.toThrow(/cannot_disable_self/);
    const second = await createEmployee(db, "admin");
    await db.pool.query("update public.employees set status = 'disabled' where role = 'admin' and id not in ($1, $2)", [owner.employeeId, second.employeeId]);
    await setStatus2(second.employeeId, "disabled");
    await expect(setStatus2(owner.employeeId, "disabled", second.authUid)).rejects.toThrow(/not_authorized/);
    await expect(setStatus2(staff.employeeId, "banned")).rejects.toThrow(/invalid_employee/);

    const list = await call<{ display_name: string; email: string; stamps: number }[]>(owner.authUid, "select public.admin_list_employees() as r");
    expect(list.find((e) => e.display_name === "Test staff")).toMatchObject({ stamps: 1 });
    expect(list.every((e) => e.email.endsWith("@test.local"))).toBe(true);
  });

  it("never leaves the shop without an owner when two owners disable each other at once", async () => {
    const a = await createEmployee(db, "admin");
    const b = await createEmployee(db, "admin");
    const first = await openTx(db, a.authUid);
    await first.query("select public.admin_set_employee_status($1, 'disabled')", [b.employeeId]);
    const second = asUser(db, b.authUid, "select public.admin_set_employee_status($1, 'disabled')", [a.employeeId]);
    await first.commit();
    await expect(second).rejects.toThrow(/not_authorized/);
    expect(await count(db, "select 1 from public.employees where role = 'admin' and status = 'active'")).toBe(1);
  });
});

describe("customers", () => {
  it("searches by name or phone (07… or +407…), filters by status, and never returns QR tokens", async () => {
    const owner = await createEmployee(db, "admin");
    const a = await createRegisteredCustomer(db);
    await db.pool.query("update public.customers set full_name = 'Maria Ionescu' where id = $1", [a.customerId]);
    const b = await createRegisteredCustomer(db);
    await db.pool.query("update public.customers set status = 'blocked', full_name = 'Ion 100%_' where id = $1", [b.customerId]);
    const list = (search: string | null, status: string | null = null) =>
      call<{ total: number; rows: Record<string, unknown>[] }>(owner.authUid, "select public.admin_list_customers($1, $2, 25, 0) as r", [search, status]);

    expect((await list(null)).total).toBe(2);
    expect((await list("maria")).rows.map((r) => r.id)).toEqual([a.customerId]);
    const local = "0" + a.phone!.slice(3);
    expect((await list(local)).rows.map((r) => r.id)).toEqual([a.customerId]);
    expect((await list(a.phone!.slice(-4))).rows.map((r) => r.id)).toContain(a.customerId);
    expect((await list(null, "blocked")).rows.map((r) => r.id)).toEqual([b.customerId]);
    expect((await list("%")).total).toBe(1); // wildcards are literal
    await expect(list(null, "deleted")).rejects.toThrow(/invalid_filter/);

    const text = JSON.stringify(await list(null)) + JSON.stringify(await call(owner.authUid, "select public.admin_customer_detail($1) as r", [a.customerId]));
    for (const token of [a.qrToken, b.qrToken]) expect(text).not.toContain(token);
  });

  it("shows balance, history and the marketing choice read-only, and audits the view", async () => {
    const { owner } = await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const c = await createRegisteredCustomer(db, { marketing: true });
    const first = await award(db, staff.authUid, c.qrToken);
    await award(db, staff.authUid, c.qrToken);
    await reverse(db, owner.authUid, first.transaction_id, "greșeală");

    const d = await call<{ card: { balance: number; number: string }; marketing: { status: string }; transactions: { type: string; reversed: boolean }[] }>(
      owner.authUid,
      "select public.admin_customer_detail($1) as r",
      [c.customerId],
    );
    expect(d.card.balance).toBe(1);
    expect(d.card.number).toBe(c.cardId.replaceAll("-", "").slice(0, 8).toUpperCase());
    expect(d.marketing.status).toBe("granted");
    expect(d.transactions.map((t) => [t.type, t.reversed])).toEqual([
      ["reversal", false],
      ["earn", false],
      ["earn", true],
    ]);
    expect(await count(db, "select 1 from public.audit_logs where action = 'customer.viewed' and target_id = $1", [c.customerId])).toBe(1);
    await expect(call(owner.authUid, "select public.admin_customer_detail($1) as r", [randomUUID()])).rejects.toThrow(/customer_not_found/);
  });
});

describe("overview and analytics", () => {
  it("counts stamps and redemptions minus reversals, and active customers from visit stamps", async () => {
    const { owner, rewardId } = await createActiveProgram(db, { required_stamps: 1 });
    const staff = await createEmployee(db, "staff");
    const a = await createRegisteredCustomer(db);
    const b = await createRegisteredCustomer(db);
    const s1 = await award(db, staff.authUid, a.qrToken);
    await award(db, staff.authUid, b.qrToken);
    await reverse(db, owner.authUid, s1.transaction_id, "greșeală");
    await redeem(db, staff.authUid, b.qrToken, rewardId);

    const o = await call<Record<string, unknown>>(owner.authUid, "select public.admin_overview() as r");
    expect(o).toMatchObject({
      customers_total: 2,
      customers_new_30d: 2,
      customers_active_30d: 1,
      stamps_total: 1,
      stamps_30d: 1,
      redemptions_total: 1,
    });
    expect((o.program as { status: string }).status).toBe("active");
  });

  it("returns an empty overview without a program and zero-filled days for an empty range", async () => {
    const owner = await createEmployee(db, "admin");
    expect(await call(owner.authUid, "select public.admin_overview() as r")).toMatchObject({ program: null, customers_total: 0, stamps_total: 0 });
    const a = await call<{ days: { stamps: number }[]; totals: Record<string, number> }>(
      owner.authUid,
      "select public.admin_analytics('2026-01-01', '2026-01-07') as r",
    );
    expect(a.days).toHaveLength(7);
    expect(a.days.every((d) => d.stamps === 0)).toBe(true);
    expect(a.totals).toEqual({ registrations: 0, stamps: 0, redemptions: 0, active_customers: 0 });
  });

  it("puts activity on Bucharest calendar days and rejects bad ranges", async () => {
    const { owner } = await createActiveProgram(db);
    const staff = await createEmployee(db, "staff");
    const c = await createRegisteredCustomer(db);
    const s = await award(db, staff.authUid, c.qrToken);
    // 22:30 UTC on 1 March is 00:30 on 2 March in Bucharest (UTC+2)
    await db.pool.query("alter table public.stamp_transactions disable trigger stamp_transactions_append_only");
    await db.pool.query("update public.stamp_transactions set created_at = '2026-03-01T22:30:00Z' where id = $1", [s.transaction_id]);
    await db.pool.query("alter table public.stamp_transactions enable trigger stamp_transactions_append_only");

    const a = await call<{ days: { day: string; stamps: number; active_customers: number }[]; employees: { name: string; stamps: number }[] }>(
      owner.authUid,
      "select public.admin_analytics('2026-03-01', '2026-03-02') as r",
    );
    expect(a.days.map((d) => [d.day, d.stamps, d.active_customers])).toEqual([
      ["2026-03-01", 0, 0],
      ["2026-03-02", 1, 1],
    ]);
    expect(a.employees).toEqual([{ name: "Test staff", stamps: 1, redemptions: 0 }]);
    for (const [from, to] of [["2026-03-02", "2026-03-01"], ["2025-01-01", "2026-03-01"]]) {
      await expect(call(owner.authUid, "select public.admin_analytics($1, $2) as r", [from, to])).rejects.toThrow(/invalid_range/);
    }
  });
});
