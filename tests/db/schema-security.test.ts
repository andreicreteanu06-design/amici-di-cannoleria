import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, award, createActiveProgram, createCard, createEmployee, createReward, freshDb, insertTx, type Db } from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

const TABLES = [
  "customers",
  "loyalty_cards",
  "stamp_transactions",
  "rewards",
  "reward_redemptions",
  "employees",
  "loyalty_programs",
  "offers",
  "consents",
  "audit_logs",
  "referrals",
  "program_state_changes",
];

describe("row level security", () => {
  it("has RLS enabled on every table", async () => {
    const { rows } = await db.pool.query(
      "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity",
    );
    expect(rows).toEqual([]);
    const { rows: all } = await db.pool.query(
      "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1",
    );
    expect(all.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
  });

  it("denies anonymous users every table", async () => {
    for (const table of TABLES) {
      await expect(asUser(db, null, `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
    }
  });

  it("denies anonymous users the ledger functions", async () => {
    await expect(asUser(db, null, "select public.award_stamp('x', gen_random_uuid(), null, null)")).rejects.toThrow(
      /permission denied/,
    );
  });

  it("shows nothing to a signed-in user who is not an employee", async () => {
    await createCard(db);
    const stranger = crypto.randomUUID();
    expect(await asUser(db, stranger, "select * from public.customers")).toEqual([]);
    expect(await asUser(db, stranger, "select id from public.loyalty_cards")).toEqual([]);
  });

  it("shows nothing to a disabled employee", async () => {
    await createCard(db);
    const { authUid } = await createEmployee(db, "staff", "disabled");
    expect(await asUser(db, authUid, "select * from public.customers")).toEqual([]);
  });

  it("lets staff read no customers, cards, consents or audit logs (migration 1200: the staff functions show what the counter needs)", async () => {
    await createCard(db);
    const { authUid } = await createEmployee(db, "staff");
    expect(await asUser(db, authUid, "select * from public.customers")).toEqual([]);
    expect(await asUser(db, authUid, "select id, status from public.loyalty_cards")).toEqual([]);
    await db.pool.query(
      "insert into public.audit_logs (action, target_table) values ('test', 'customers')",
    );
    expect(await asUser(db, authUid, "select * from public.audit_logs")).toEqual([]);
  });

  it("lets the owner read audit logs", async () => {
    await db.pool.query("insert into public.audit_logs (action, target_table) values ('test', 'customers')");
    const { authUid } = await createEmployee(db, "admin");
    // Creating the employee is itself audited, so look only for the test entry.
    expect(await asUser(db, authUid, "select * from public.audit_logs where action = 'test'")).toHaveLength(1);
  });

  it("does not let employees write the ledger or balances directly", async () => {
    const { programId } = await createActiveProgram(db);
    const { cardId } = await createCard(db);
    const txId = await insertTx(db, cardId, programId, "earn", 1);
    const { authUid } = await createEmployee(db, "admin");
    await expect(
      asUser(
        db,
        authUid,
        "insert into public.stamp_transactions (card_id, program_id, type, delta) values ($1, $2, 'earn', 5)",
        [cardId, programId],
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, authUid, "update public.stamp_transactions set delta = 50 where id = $1", [txId])).rejects.toThrow(
      /permission denied/,
    );
    await expect(asUser(db, authUid, "delete from public.stamp_transactions where id = $1", [txId])).rejects.toThrow(
      /permission denied/,
    );
    await expect(asUser(db, authUid, "update public.customers set status = 'blocked'")).rejects.toThrow(/permission denied/);
  });
});

describe("append-only records", () => {
  it("blocks updates and deletes on the ledger even for the database owner", async () => {
    const { programId } = await createActiveProgram(db);
    const { cardId } = await createCard(db);
    const txId = await insertTx(db, cardId, programId, "earn", 1);
    await expect(db.pool.query("update public.stamp_transactions set delta = 9 where id = $1", [txId])).rejects.toThrow(
      /append-only/,
    );
    await expect(db.pool.query("delete from public.stamp_transactions where id = $1", [txId])).rejects.toThrow(/append-only/);
  });

  it("blocks updates and deletes on audit logs and consents", async () => {
    const { customerId } = await createCard(db);
    await db.pool.query("insert into public.audit_logs (action, target_table) values ('x', 'customers')");
    await db.pool.query(
      "insert into public.consents (customer_id, purpose, text_version, status, collection_method) values ($1, 'marketing_sms', 'v1', 'granted', 'web_form')",
      [customerId],
    );
    await expect(db.pool.query("delete from public.audit_logs")).rejects.toThrow(/append-only/);
    await expect(db.pool.query("update public.consents set status = 'revoked'")).rejects.toThrow(/append-only/);
  });
});

describe("constraints", () => {
  it("rejects phone numbers that are not normalized E.164", async () => {
    for (const phone of ["0722123456", "+40 722 123 456", "+0722123456", "40722123456"]) {
      await expect(
        db.pool.query("insert into public.customers (full_name, phone_e164) values ('A', $1)", [phone]),
        phone,
      ).rejects.toThrow(/check constraint/);
    }
  });

  it("rejects a duplicate phone number", async () => {
    await db.pool.query("insert into public.customers (full_name, phone_e164) values ('A', '+40722123456')");
    await expect(
      db.pool.query("insert into public.customers (full_name, phone_e164) values ('B', '+40722123456')"),
    ).rejects.toThrow(/duplicate key/);
  });

  it("generates a long random QR token for each card", async () => {
    const a = await createCard(db);
    const b = await createCard(db);
    expect(a.qrToken).toMatch(/^[0-9a-f]{64}$/);
    expect(a.qrToken).not.toEqual(b.qrToken);
  });

  it("allows only one active card per customer", async () => {
    const { customerId } = await createCard(db);
    await expect(
      db.pool.query("insert into public.loyalty_cards (customer_id) values ($1)", [customerId]),
    ).rejects.toThrow(/duplicate key/);
    await db.pool.query("update public.loyalty_cards set status = 'replaced' where customer_id = $1", [customerId]);
    await db.pool.query("insert into public.loyalty_cards (customer_id) values ($1)", [customerId]);
  });
});

describe("loyalty program lifecycle", () => {
  it("starts in draft with no commercial rules assumed", async () => {
    const { rows } = await db.pool.query("insert into public.loyalty_programs (name) values ('P') returning *");
    expect(rows[0]).toMatchObject({
      status: "draft",
      stamp_threshold: null,
      signup_bonus_enabled: false,
      min_receipt_amount: null,
      stamp_inactivity_expiry_days: null,
      min_minutes_between_stamps: null,
      double_stamp_schedule: [],
      approved_by: null,
      approved_at: null,
    });
  });

  it("cannot be activated without a threshold and owner approval", async () => {
    const { rows } = await db.pool.query("insert into public.loyalty_programs (name) values ('P') returning id");
    await createReward(db, rows[0].id);
    await expect(
      db.pool.query("update public.loyalty_programs set status = 'active' where id = $1", [rows[0].id]),
    ).rejects.toThrow(/check constraint/);
  });

  it("cannot be activated without an active reward", async () => {
    const owner = await createEmployee(db, "admin");
    const { rows } = await db.pool.query(
      "insert into public.loyalty_programs (name, stamp_threshold) values ('P', 5) returning id",
    );
    await expect(
      db.pool.query(
        "update public.loyalty_programs set status = 'active', approved_by = $2, approved_at = now() where id = $1",
        [rows[0].id, owner.employeeId],
      ),
    ).rejects.toThrow(/active reward/);
  });

  it("allows only one active program", async () => {
    await createActiveProgram(db);
    await expect(createActiveProgram(db)).rejects.toThrow(/duplicate key/);
  });

  it("rejects a malformed double-stamp schedule", async () => {
    for (const schedule of [{}, [{ dow: 7, start: "14:00", end: "17:00" }], [{ dow: 1, start: "17:00", end: "14:00" }], [{ dow: 1, start: "2pm", end: "17:00" }]]) {
      await expect(
        db.pool.query("insert into public.loyalty_programs (name, double_stamp_schedule) values ('P', $1)", [
          JSON.stringify(schedule),
        ]),
        JSON.stringify(schedule),
      ).rejects.toThrow(/check constraint/);
    }
  });

  it("records changes to program configuration in the audit log", async () => {
    await createActiveProgram(db);
    const { rows } = await db.pool.query(
      "select action from public.audit_logs where target_table = 'loyalty_programs' order by created_at",
    );
    expect(rows.map((r) => r.action)).toEqual(["loyalty_programs.insert", "loyalty_programs.update"]);
  });

  it("refuses stamps while the program is paused", async () => {
    const { programId } = await createActiveProgram(db);
    await db.pool.query("update public.loyalty_programs set status = 'paused' where id = $1", [programId]);
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db, "staff");
    await expect(award(db, staff.authUid, qrToken)).rejects.toThrow(/program_not_active/);
  });
});
