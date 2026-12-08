/**
 * DATABASE consistency checks over all migrations (100–900), run on the built template:
 * ordering, privileges, search_path, ownership and the exact set of RLS policies.
 * A new policy or grant must be added here on purpose.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALL_MIGRATIONS_APPLIED, executableByPublic, migrationMarkers, extraTableGrants, functionSettings, policies, POLICIES, readableCardColumns } from "./catalog";
import { asUser, createEmployee, createPhoneUser, createRegisteredCustomer, freshDb, type Db } from "./helpers";

let db: Db;
const q = () => db.pool.query.bind(db.pool);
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
  it("contain every migration 100 → 1000 (the marker check the hosted test reuses)", async () => {
    expect(await migrationMarkers(q())).toEqual(ALL_MIGRATIONS_APPLIED);
  });

  it("grant EXECUTE to PUBLIC on no function in public or private", async () => {
    expect(await executableByPublic(q())).toEqual([]);
  });

  it("pin search_path on every function and keep them owned by the migration owner", async () => {
    const rows = await functionSettings(q());
    expect(rows.length).toBeGreaterThan(15);
    for (const row of rows) {
      expect(row.proconfig, row.fn).toContain('search_path=""');
      expect(row.owner, row.fn).toBe("postgres");
    }
  });

  it("give anon nothing and authenticated only SELECT on tables", async () => {
    expect(await extraTableGrants(q())).toEqual([]);
  });

  it("keep loyalty_cards.qr_token unreadable for authenticated", async () => {
    expect(await readableCardColumns(q())).toEqual(["created_at", "customer_id", "id", "status"]);
  });

  it("have exactly the intended RLS policies: SELECT only, for authenticated only", async () => {
    const rows = await policies(q());
    for (const r of rows) {
      expect([r.cmd, r.roles, r.permissive], r.policyname).toEqual(["SELECT", "{authenticated}", "PERMISSIVE"]);
    }
    expect(rows.map((r) => `${r.tablename}.${r.policyname}`)).toEqual(POLICIES);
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
