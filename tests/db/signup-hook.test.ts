/**
 * DATABASE tests for the Supabase "Before User Created" Auth hook (real PostgreSQL 17),
 * called the way Supabase calls it, as the supabase_auth_admin role.
 * Event shapes follow supabase/auth (internal/api/signup.go ToUserModel): app_metadata.provider
 * is the sign-up provider ("phone", "email", an OAuth name, "sso:<id>", "web3"); anonymous users
 * have no provider and is_anonymous = true. Which flows call the hook: docs/CUSTOMER.md.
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
  const appMetadata = user.provider ? { provider: user.provider, providers: [user.provider] } : {};
  return {
    metadata: { uuid: crypto.randomUUID(), time: new Date().toISOString(), name: "before-user-created", ip_address: "127.0.0.1" },
    user: {
      id: crypto.randomUUID(),
      aud: "authenticated",
      role: "",
      email: user.email ?? "",
      phone: user.phone ?? "",
      app_metadata: appMetadata,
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

  it("rejects every email sign-up, including public sign-up, invites and magic links", async () => {
    // Staff accounts are created with the Admin API (Dashboard "Add user"), which does not call this hook.
    for (const email of ["someone@example.ro", "owner@cannoleria.ro"]) {
      expect(await hook(event({ email, provider: "email" }))).toEqual(REJECTED);
    }
  });

  it("rejects anonymous, OAuth, SSO, Web3 and mixed sign-ups", async () => {
    expect(await hook(event({ is_anonymous: true }))).toEqual(REJECTED);
    expect(await hook(event({ email: "someone@gmail.com", provider: "google" }))).toEqual(REJECTED);
    expect(await hook(event({ email: "a@company.ro", provider: "sso:5f0f3b1e-0000-0000-0000-000000000000" }))).toEqual(REJECTED);
    expect(await hook(event({ provider: "web3" }))).toEqual(REJECTED);
    expect(await hook(event({ phone: "40722123456", provider: "email", email: "x@example.ro" }))).toEqual(REJECTED);
    expect(await hook(event({ phone: "40722123456", provider: "phone", email: "x@example.ro" }))).toEqual(REJECTED);
    expect(await hook(event({ phone: "40722123456", provider: "google" }))).toEqual(REJECTED);
    expect(await hook(event({ phone: "40722123456", provider: "phone", is_anonymous: true }))).toEqual(REJECTED);
  });

  it("rejects a malformed event instead of letting it through", async () => {
    await expect(hook({} as ReturnType<typeof event>)).resolves.toEqual(REJECTED);
  });

  it("no longer has a staff email allowlist that public sign-up could use", async () => {
    const { rows } = await db.pool.query("select to_regclass('private.staff_signup_allowlist') as t");
    expect(rows).toEqual([{ t: null }]);
  });

  it("cannot be called through the API roles", async () => {
    await expect(asUser(db, null, "select private.hook_before_user_created('{}'::jsonb)")).rejects.toThrow(/permission denied/);
    await expect(asUser(db, crypto.randomUUID(), "select private.hook_before_user_created('{}'::jsonb)")).rejects.toThrow(
      /permission denied/,
    );
  });
});
