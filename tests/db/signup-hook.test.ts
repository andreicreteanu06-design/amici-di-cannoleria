/**
 * DATABASE tests for the Supabase "Before User Created" Auth hook (real PostgreSQL 17).
 * The event shape follows the Supabase docs; the hook is called the way Supabase
 * calls it, as the supabase_auth_admin role. Whether Supabase actually invokes the
 * hook can only be confirmed on a real project (see docs/CUSTOMER.md).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, freshDb, type Db } from "./helpers";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.drop();
});

function event(user: { email?: string; phone?: string; provider?: string; is_anonymous?: boolean }) {
  return {
    metadata: { uuid: crypto.randomUUID(), time: new Date().toISOString(), name: "before-user-created", ip_address: "127.0.0.1" },
    user: {
      id: crypto.randomUUID(),
      aud: "authenticated",
      role: "",
      email: user.email ?? "",
      phone: user.phone ?? "",
      app_metadata: { provider: user.provider ?? "email", providers: [user.provider ?? "email"] },
      user_metadata: {},
      identities: [],
      is_anonymous: user.is_anonymous ?? false,
    },
  };
}

async function hook(e: ReturnType<typeof event>) {
  const client = await db.pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role supabase_auth_admin");
    const { rows } = await client.query("select private.hook_before_user_created($1) as r", [JSON.stringify(e)]);
    await client.query("commit");
    return rows[0].r;
  } finally {
    client.release();
  }
}

const REJECTED = { error: { http_code: 403, message: "Sign-ups are restricted." } };

describe("before-user-created hook", () => {
  it("allows phone OTP sign-ups (customers)", async () => {
    expect(await hook(event({ phone: "40722123456", provider: "phone" }))).toEqual({});
  });

  it("rejects email sign-ups that the owner did not allow", async () => {
    expect(await hook(event({ email: "someone@example.ro" }))).toEqual(REJECTED);
  });

  it("allows an email the owner put on the staff allowlist, case-insensitively", async () => {
    await db.pool.query("insert into private.staff_signup_allowlist (email) values ('ana@example.ro')");
    expect(await hook(event({ email: "Ana@Example.ro" }))).toEqual({});
  });

  it("rejects anonymous, OAuth and mixed sign-ups", async () => {
    await db.pool.query("insert into private.staff_signup_allowlist (email) values ('ana@example.ro')");
    expect(await hook(event({ is_anonymous: true }))).toEqual(REJECTED);
    expect(await hook(event({ email: "someone@gmail.com", provider: "google" }))).toEqual(REJECTED);
    expect(await hook(event({ phone: "40722123456", provider: "email", email: "x@example.ro" }))).toEqual(REJECTED);
    expect(await hook(event({ phone: "40722123456", provider: "google" }))).toEqual(REJECTED);
  });

  it("cannot be called or read through the API roles", async () => {
    await expect(asUser(db, null, "select private.hook_before_user_created('{}'::jsonb)")).rejects.toThrow(/permission denied/);
    await expect(asUser(db, crypto.randomUUID(), "select private.hook_before_user_created('{}'::jsonb)")).rejects.toThrow(
      /permission denied/,
    );
    await expect(asUser(db, crypto.randomUUID(), "select * from private.staff_signup_allowlist")).rejects.toThrow(/permission denied/);
  });
});
