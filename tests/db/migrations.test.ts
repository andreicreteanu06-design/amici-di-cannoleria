/**
 * DATABASE consistency checks over all migrations (100–700), run on the built template:
 * ordering, privileges, search_path, ownership and the exact set of RLS policies.
 * A new policy or grant must be added here on purpose.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createEmployee, createPhoneUser, createRegisteredCustomer, freshDb, type Db } from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

describe("migration files", () => {
  it("have unique, strictly increasing timestamp names", () => {
    const files = readdirSync(join(process.cwd(), "supabase", "migrations")).filter((f) => f.endsWith(".sql"));
    for (const f of files) expect(f).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
    const stamps = files.map((f) => f.slice(0, 14));
    expect([...stamps].sort()).toEqual(stamps);
    expect(new Set(stamps).size).toBe(stamps.length);
  });
});

describe("privileges after all migrations", () => {
  it("grant EXECUTE to PUBLIC on no function in public or private", async () => {
    const { rows } = await db.pool.query(
      `select n.nspname || '.' || p.proname as fn
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
              lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where n.nspname in ('public', 'private') and a.grantee = 0 and a.privilege_type = 'EXECUTE'`,
    );
    expect(rows).toEqual([]);
  });

  it("pin search_path on every function and keep them owned by the migration owner", async () => {
    const { rows } = await db.pool.query(
      `select n.nspname || '.' || p.proname as fn, p.proconfig, pg_get_userbyid(p.proowner) as owner
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')`,
    );
    expect(rows.length).toBeGreaterThan(15);
    for (const row of rows) {
      expect(row.proconfig, row.fn).toContain('search_path=""');
      expect(row.owner, row.fn).toBe("postgres");
    }
  });

  it("give anon nothing and authenticated only SELECT on tables", async () => {
    const { rows } = await db.pool.query(
      `select grantee, table_schema || '.' || table_name as t, privilege_type
         from information_schema.role_table_grants
        where grantee in ('anon', 'authenticated', 'PUBLIC') and table_schema in ('public', 'private')
          and not (grantee = 'authenticated' and privilege_type = 'SELECT' and table_schema = 'public')`,
    );
    expect(rows).toEqual([]);
  });

  it("keep loyalty_cards.qr_token unreadable for authenticated", async () => {
    const { rows } = await db.pool.query(
      `select column_name from information_schema.column_privileges
        where grantee = 'authenticated' and table_name = 'loyalty_cards' and privilege_type = 'SELECT' order by 1`,
    );
    expect(rows.map((r) => r.column_name)).toEqual(["created_at", "customer_id", "id", "status"]);
  });

  it("have exactly the intended RLS policies: SELECT only, for authenticated only", async () => {
    const { rows } = await db.pool.query(
      `select tablename, policyname, cmd, roles::text as roles, permissive from pg_policies where schemaname = 'public' order by 1, 2`,
    );
    for (const r of rows) {
      expect([r.cmd, r.roles, r.permissive], r.policyname).toEqual(["SELECT", "{authenticated}", "PERMISSIVE"]);
    }
    expect(rows.map((r) => `${r.tablename}.${r.policyname}`)).toEqual([
      "audit_logs.audit_logs_read",
      "consents.consents_read",
      "consents.consents_read_own",
      "customers.customers_read",
      "customers.customers_read_own",
      "employees.employees_read",
      "loyalty_cards.loyalty_cards_read",
      "loyalty_programs.loyalty_programs_read",
      "loyalty_programs.loyalty_programs_read_live",
      "offers.offers_read",
      "referrals.referrals_read",
      "reward_redemptions.reward_redemptions_read",
      "rewards.rewards_read",
      "rewards.rewards_read_live",
      "stamp_transactions.stamp_transactions_read",
    ]);
  });
});

describe("employee provisioning guard (migration 700)", () => {
  const link = (authUid: string, role = "staff") =>
    db.pool.query("insert into public.employees (auth_user_id, display_name, role) values ($1, 'Nou', $2)", [authUid, role]);

  it("links an email account created for staff", async () => {
    const authUid = crypto.randomUUID();
    await db.pool.query("insert into auth.users (id, email) values ($1, 'nou@example.ro')", [authUid]);
    await link(authUid, "admin");
    expect((await db.pool.query("select role from public.employees where auth_user_id = $1", [authUid])).rows).toEqual([{ role: "admin" }]);
  });

  it("refuses a phone-only (customer) account and a registered customer, even with an email", async () => {
    const phoneUser = await createPhoneUser(db);
    await expect(link(phoneUser.authUid)).rejects.toThrow(/employee_needs_email_account/);
    const customer = await createRegisteredCustomer(db);
    await db.pool.query("update auth.users set email = 'client@example.ro' where id = $1", [customer.authUid]);
    await expect(link(customer.authUid, "admin")).rejects.toThrow(/employee_is_customer/);
    await expect(link(crypto.randomUUID())).rejects.toThrow(); // no such Auth user
  });

  it("refuses moving an existing employee row onto a customer account", async () => {
    const staff = await createEmployee(db, "staff");
    const customer = await createRegisteredCustomer(db);
    await expect(
      db.pool.query("update public.employees set auth_user_id = $1 where auth_user_id = $2", [customer.authUid, staff.authUid]),
    ).rejects.toThrow(/employee_needs_email_account|employee_is_customer/);
  });

  it("gives a new Auth account no employee rights until the owner adds the row", async () => {
    const authUid = crypto.randomUUID();
    await db.pool.query("insert into auth.users (id, email) values ($1, 'nou@example.ro')", [authUid]);
    expect(await asUser(db, authUid, "select private.is_employee() as e")).toEqual([{ e: false }]);
    expect(await asUser(db, authUid, "select * from public.employees")).toEqual([]);
  });
});
