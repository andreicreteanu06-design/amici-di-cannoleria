/**
 * Phase 3 authorization checks at the database layer. Real PostgreSQL 17 with
 * the Supabase stub: JWT claims are set the way PostgREST sets them, but no real
 * Supabase Auth server is involved (see tests/integration for that).
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createActiveProgram, createCard, createEmployee, freshDb, insertTx, type Db } from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

/** Runs a statement as `authenticated` with arbitrary JWT claims (what a forged-looking token would carry). */
async function withClaims(claims: Record<string, unknown>, sql: string, params: unknown[] = []) {
  const client = await db.pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    const { rows } = await client.query(sql, params);
    await client.query("commit");
    return rows;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

describe("function execution privileges", () => {
  const executable = async (role: string) => {
    const { rows } = await db.pool.query(
      `select n.nspname || '.' || p.proname as fn
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and has_function_privilege($1, p.oid, 'execute')
        order by 1`,
      [role],
    );
    return rows.map((r) => r.fn);
  };

  it("lets anonymous users execute nothing", async () => {
    expect(await executable("anon")).toEqual([]);
  });

  it("lets signed-in users execute only the ledger API, the customer API and the RLS helpers", async () => {
    expect(await executable("authenticated")).toEqual([
      "private.current_customer_id",
      "private.is_admin",
      "private.is_employee",
      "public.admin_analytics",
      "public.admin_customer_detail",
      "public.admin_get_program",
      "public.admin_list_customers",
      "public.admin_list_employees",
      "public.admin_list_redemptions",
      "public.admin_list_rewards",
      "public.admin_overview",
      "public.admin_provision_employee",
      "public.admin_save_program",
      "public.admin_save_reward",
      "public.admin_set_employee_status",
      "public.admin_set_program_status",
      "public.admin_set_reward_active",
      "public.award_stamp",
      "public.award_stamp_by_phone",
      "public.calculate_stamp_balance",
      "public.get_my_card",
      "public.redeem_reward",
      "public.register_customer",
      "public.reverse_stamp_transaction",
      "public.rotate_card_qr_token",
      "public.set_marketing_consent",
      "public.staff_card_preview",
      "public.staff_find_customer",
      "public.staff_recent_operations",
    ]);
  });

  it("pins search_path on every SECURITY DEFINER function", async () => {
    const { rows } = await db.pool.query(
      `select n.nspname || '.' || p.proname as fn, p.proconfig
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and p.prosecdef`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.proconfig, row.fn).toContain('search_path=""');
  });
});

describe("employee identity comes from the session, not the client", () => {
  it("ignores a role or admin flag claimed in the token", async () => {
    await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db, "staff");
    const forged = { sub: staff.authUid, role: "authenticated", user_role: "admin", app_metadata: { role: "admin" } };
    const awarded = await withClaims(forged, "select public.award_stamp($1, gen_random_uuid(), null, null) as r", [qrToken]);
    await expect(
      withClaims(forged, "select public.reverse_stamp_transaction($1, 'x', gen_random_uuid())", [awarded[0].r.transaction_id]),
    ).rejects.toThrow(/not_authorized/);
  });

  it("records the calling employee on stamps and redemptions", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { required_stamps: 1 });
    const { qrToken, cardId } = await createCard(db);
    await insertTx(db, cardId, programId, "earn", 1);
    const a = await createEmployee(db, "staff");
    await createEmployee(db, "staff");
    const claims = { sub: a.authUid, role: "authenticated" };
    await withClaims(claims, "select public.award_stamp($1, gen_random_uuid(), null, null)", [qrToken]);
    await withClaims(claims, "select public.redeem_reward($1, $2, gen_random_uuid())", [qrToken, rewardId]);
    const { rows } = await db.pool.query(
      "select distinct employee_id from public.stamp_transactions where employee_id is not null union select employee_id from public.reward_redemptions",
    );
    expect(rows).toEqual([{ employee_id: a.employeeId }]);
  });

  it("treats a token for an unknown user as unauthorized", async () => {
    await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    await expect(
      withClaims({ sub: randomUUID(), role: "authenticated" }, "select public.award_stamp($1, gen_random_uuid(), null, null)", [
        qrToken,
      ]),
    ).rejects.toThrow(/not_authorized/);
  });
});

describe("employees cannot change who they are", () => {
  it("denies inserting, promoting or re-enabling employee accounts", async () => {
    const staff = await createEmployee(db, "staff");
    const claims = { sub: staff.authUid, role: "authenticated" };
    await expect(withClaims(claims, "update public.employees set role = 'admin' where auth_user_id = $1", [staff.authUid])).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      withClaims(claims, "insert into public.employees (auth_user_id, display_name, role) values ($1, 'Me', 'admin')", [staff.authUid]),
    ).rejects.toThrow(/permission denied/);
    await expect(withClaims(claims, "delete from public.employees")).rejects.toThrow(/permission denied/);
  });

  it("hides the employee list from signed-in users who are not employees", async () => {
    await createEmployee(db, "admin");
    expect(await withClaims({ sub: randomUUID(), role: "authenticated" }, "select * from public.employees")).toEqual([]);
  });
});

describe("inactive employees", () => {
  it("cannot award, redeem or reverse", async () => {
    const { programId, rewardId } = await createActiveProgram(db, { required_stamps: 1 });
    const { qrToken, cardId } = await createCard(db);
    const txId = await insertTx(db, cardId, programId, "earn", 2);
    const owner = await createEmployee(db, "admin", "disabled");
    const claims = { sub: owner.authUid, role: "authenticated" };
    await expect(withClaims(claims, "select public.award_stamp($1, gen_random_uuid(), null, null)", [qrToken])).rejects.toThrow(
      /not_authorized/,
    );
    await expect(withClaims(claims, "select public.redeem_reward($1, $2, gen_random_uuid())", [qrToken, rewardId])).rejects.toThrow(
      /not_authorized/,
    );
    await expect(withClaims(claims, "select public.reverse_stamp_transaction($1, 'x', gen_random_uuid())", [txId])).rejects.toThrow(
      /not_authorized/,
    );
  });

  it("lose access as soon as they are disabled, even with a still-valid token", async () => {
    await createActiveProgram(db);
    const { qrToken } = await createCard(db);
    const staff = await createEmployee(db, "staff");
    const claims = { sub: staff.authUid, role: "authenticated" };
    await withClaims(claims, "select public.award_stamp($1, gen_random_uuid(), null, null)", [qrToken]);
    await db.pool.query("update public.employees set status = 'disabled' where id = $1", [staff.employeeId]);
    await expect(withClaims(claims, "select public.award_stamp($1, gen_random_uuid(), null, null)", [qrToken])).rejects.toThrow(
      /not_authorized/,
    );
    expect(await withClaims(claims, "select * from public.customers")).toEqual([]);
  });
});
