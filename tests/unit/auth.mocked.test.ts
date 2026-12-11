/**
 * MOCKED tests. Supabase is replaced by an in-memory fake, so these check our
 * authorization decisions (who is redirected where), not Supabase itself.
 * Real Supabase behaviour is covered by tests/integration/supabase-auth.test.ts.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));

import { createServerClient } from "@supabase/ssr";
import { requireEmployee } from "@/lib/auth";
import { signIn, signOut } from "@/lib/auth-actions";
import { createClient } from "@/lib/supabase/server";
import { proxy } from "@/proxy";

type Row = { id: string; display_name: string; role: string } | null;

function fakeSupabase(opts: { sub?: string; claims?: Record<string, unknown>; employee?: Row; badPassword?: boolean } = {}) {
  const calls = { table: "", filters: [] as [string, unknown][], signOut: 0 };
  const query = {
    select: () => query,
    eq: (column: string, value: unknown) => {
      calls.filters.push([column, value]);
      return query;
    },
    maybeSingle: async () => ({ data: opts.employee ?? null, error: null }),
  };
  const client = {
    calls,
    auth: {
      getClaims: async () =>
        opts.sub ? { data: { claims: { sub: opts.sub, amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 60 }], ...opts.claims } }, error: null } : { data: null, error: null },
      signInWithPassword: async () =>
        opts.badPassword
          ? { data: { user: null, session: null }, error: { message: "Invalid login credentials" } }
          : { data: { user: { id: opts.sub } }, error: null },
      signOut: async () => {
        calls.signOut += 1;
        return { error: null };
      },
    },
    from: (table: string) => {
      calls.table = table;
      return query;
    },
  };
  vi.mocked(createClient).mockResolvedValue(client as never);
  vi.mocked(createServerClient).mockReturnValue(client as never);
  return client;
}

/** Returns the path a Next.js redirect() pointed to, or null if the call did not redirect. */
async function redirectedTo(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    const digest = (error as { digest?: string }).digest;
    if (digest?.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw error;
  }
}

const staffRow = { id: "emp-staff", display_name: "Ana", role: "staff" };
const adminRow = { id: "emp-admin", display_name: "Owner", role: "admin" };

function loginForm(email: string, password: string) {
  const form = new FormData();
  form.set("email", email);
  form.set("password", password);
  return form;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("requireEmployee (page guard) [mocked]", () => {
  it("sends a visitor without a session to the login page", async () => {
    fakeSupabase();
    expect(await redirectedTo(() => requireEmployee(["admin", "staff"]))).toBe("/login");
  });

  it("sends a signed-in user who is not an active employee to the login page", async () => {
    fakeSupabase({ sub: "user-1", employee: null });
    expect(await redirectedTo(() => requireEmployee(["admin", "staff"]))).toBe("/login");
  });

  it("looks the employee up by the verified session user and only among active employees", async () => {
    const client = fakeSupabase({ sub: "user-1", employee: staffRow });
    await requireEmployee(["admin", "staff"]);
    expect(client.calls.table).toBe("employees");
    expect(client.calls.filters).toEqual([
      ["auth_user_id", "user-1"],
      ["status", "active"],
    ]);
  });

  it("lets staff into staff pages", async () => {
    fakeSupabase({ sub: "user-1", employee: staffRow });
    await expect(requireEmployee(["admin", "staff"])).resolves.toEqual({ id: "emp-staff", displayName: "Ana", role: "staff" });
  });

  it("keeps staff out of owner pages", async () => {
    fakeSupabase({ sub: "user-1", employee: staffRow });
    expect(await redirectedTo(() => requireEmployee(["admin"]))).toBe("/staff");
  });

  it("ignores a role claimed in the token and uses the database role", async () => {
    fakeSupabase({ sub: "user-1", claims: { role: "admin", app_metadata: { role: "admin" } }, employee: staffRow });
    expect(await redirectedTo(() => requireEmployee(["admin"]))).toBe("/staff");
  });

  it("lets the owner into owner pages and staff pages", async () => {
    fakeSupabase({ sub: "user-2", employee: adminRow });
    await expect(requireEmployee(["admin"])).resolves.toMatchObject({ role: "admin" });
    await expect(requireEmployee(["admin", "staff"])).resolves.toMatchObject({ role: "admin" });
  });
});

describe("signIn / signOut actions [mocked]", () => {
  it("rejects malformed input without calling Supabase", async () => {
    const client = fakeSupabase();
    const spy = vi.spyOn(client.auth, "signInWithPassword");
    expect(await signIn(undefined, loginForm("not-an-email", "x"))).toEqual({ error: "Email sau parolă greșită." });
    expect(await signIn(undefined, loginForm("a@b.ro", ""))).toEqual({ error: "Email sau parolă greșită." });
    expect(spy).not.toHaveBeenCalled();
  });

  it("returns a generic error for invalid credentials", async () => {
    fakeSupabase({ badPassword: true });
    expect(await signIn(undefined, loginForm("ana@example.ro", "wrong"))).toEqual({ error: "Email sau parolă greșită." });
  });

  it("sends staff to the staff page and the owner to the owner page", async () => {
    fakeSupabase({ sub: "user-1", employee: staffRow });
    expect(await redirectedTo(() => signIn(undefined, loginForm("ana@example.ro", "secret")))).toBe("/staff");
    fakeSupabase({ sub: "user-2", employee: adminRow });
    expect(await redirectedTo(() => signIn(undefined, loginForm("owner@example.ro", "secret")))).toBe("/admin");
  });

  it("signs out again a valid account that is not an active employee", async () => {
    const client = fakeSupabase({ sub: "user-3", employee: null });
    expect(await signIn(undefined, loginForm("x@example.ro", "secret"))).toEqual({ error: "Contul nu are acces la aplicație." });
    expect(client.calls.signOut).toBe(1);
  });

  it("signs out and returns to the login page", async () => {
    const client = fakeSupabase({ sub: "user-1", employee: staffRow });
    expect(await redirectedTo(() => signOut())).toBe("/login");
    expect(client.calls.signOut).toBe(1);
  });
});

describe("proxy (optimistic redirect + session refresh) [mocked]", () => {
  const request = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));

  it("redirects visitors without a session away from staff and owner pages", async () => {
    fakeSupabase();
    for (const path of ["/staff", "/admin", "/admin/settings"]) {
      const response = await proxy(request(path));
      expect(response.status, path).toBe(307);
      expect(new URL(response.headers.get("location")!).pathname, path).toBe("/login");
    }
  });

  it("lets visitors reach public pages", async () => {
    fakeSupabase();
    for (const path of ["/", "/login", "/inscriere", "/staffing"]) {
      expect((await proxy(request(path))).headers.get("location"), path).toBeNull();
    }
  });

  it("passes signed-in users through; the page itself checks the role", async () => {
    fakeSupabase({ sub: "user-1" });
    expect((await proxy(request("/admin"))).headers.get("location")).toBeNull();
  });

  it("puts a fresh nonce policy on pages and redirects, the same one Next.js reads from the request", async () => {
    const seen: string[] = [];
    for (const [sub, path] of [["user-1", "/admin"], [undefined, "/admin"], [undefined, "/"]] as const) {
      fakeSupabase({ sub });
      const req = request(path);
      const response = await proxy(req);
      const csp = response.headers.get("content-security-policy") ?? "";
      expect(csp, path).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/]+=*' 'strict-dynamic'/);
      expect(csp, path).toContain("connect-src 'self' https://example.supabase.co");
      expect(req.headers.get("content-security-policy"), path).toBe(csp);
      seen.push(csp);
    }
    expect(new Set(seen).size).toBe(seen.length);
  });
});
