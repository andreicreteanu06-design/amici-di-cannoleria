/**
 * REAL check of the hosted database after the migrations were applied: the same catalog
 * assertions as the local tests (tests/db/catalog.ts), now against Supabase's own roles and
 * default privileges, which the local stub only imitates. Read-only (the session is set
 * read-only). Needs SUPABASE_DB_URL: the development project's Postgres connection string
 * (Project Settings > Database > Connection string, session pooler). Test machines only.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  AUTHENTICATED_API,
  executableBy,
  executableByPublic,
  extraTableGrants,
  functionSettings,
  migrationMarkers,
  ALL_MIGRATIONS_APPLIED,
  policies,
  POLICIES,
  readableCardColumns,
  tablesWithoutRls,
} from "../db/catalog";
import { describeHosted, env } from "./hosted";

describeHosted("database security shape after the migrations", ["SUPABASE_DB_URL"], () => {
  let pool: Pool;
  const q = (sql: string, params?: unknown[]) => pool.query(sql, params);

  beforeAll(() => {
    pool = new Pool({
      connectionString: env.SUPABASE_DB_URL,
      // shortcut: TLS without certificate pinning for read-only catalog queries from a dev machine; pin Supabase's CA if this ever runs in CI.
      ssl: { rejectUnauthorized: false },
      options: "-c default_transaction_read_only=on",
      max: 2,
    });
  });
  afterAll(async () => {
    await pool?.end();
  });

  it("has all nine migrations' functions, executable by signed-in users exactly as intended", async () => {
    expect(await executableBy(q, "authenticated")).toEqual(AUTHENTICATED_API);
  });

  it("gives anonymous callers and PUBLIC no function at all", async () => {
    expect(await executableBy(q, "anon")).toEqual([]);
    expect(await executableByPublic(q)).toEqual([]);
  });

  it("pins search_path on every function, owned by postgres", async () => {
    for (const f of await functionSettings(q)) {
      expect(f.proconfig, f.fn).toContain('search_path=""');
      expect(f.owner, f.fn).toBe("postgres");
    }
  });

  it("enables RLS on every table, with only the intended SELECT policies", async () => {
    expect(await tablesWithoutRls(q)).toEqual([]);
    const rows = await policies(q);
    for (const r of rows) expect([r.cmd, r.roles, r.permissive], r.policyname).toEqual(["SELECT", "{authenticated}", "PERMISSIVE"]);
    expect(rows.map((r) => `${r.tablename}.${r.policyname}`)).toEqual(POLICIES);
  });

  it("keeps table writes away from API roles and qr_token unreadable", async () => {
    expect(await extraTableGrants(q)).toEqual([]);
    expect(await readableCardColumns(q)).toEqual(["created_at", "customer_id", "id", "status"]);
  });

  it("lets the Auth server run the sign-up hook and nobody else", async () => {
    const { rows } = await q(
      `select r.rolname from pg_roles r
        where r.rolname in ('supabase_auth_admin', 'anon', 'authenticated')
          and has_function_privilege(r.rolname, 'private.hook_before_user_created(jsonb)', 'execute') order by 1`,
    );
    expect(rows.map((r) => r.rolname)).toEqual(["supabase_auth_admin"]);
  });

  it("has migrations 100 → 1500 applied, in file order where the Supabase CLI recorded them", async () => {
    const local = readdirSync(join(process.cwd(), "supabase", "migrations")).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 14)).sort();
    const { rows: history } = await q("select to_regclass('supabase_migrations.schema_migrations') is not null as present");
    if (history[0].present) {
      // Applied with `supabase db push`: the recorded versions are exactly the local files, in order.
      const { rows } = await q("select version from supabase_migrations.schema_migrations order by version");
      expect(rows.map((r) => String(r.version))).toEqual(local);
    }
    // Applied either way: one object only each migration creates or changes (same check as tests/db/migrations.test.ts).
    expect(await migrationMarkers(q)).toEqual(ALL_MIGRATIONS_APPLIED);
  });
});
