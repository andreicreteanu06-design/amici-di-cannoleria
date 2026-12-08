/**
 * MOCKED tests for the staff password reset (Phase 8A). Supabase Auth is an in-memory fake: the
 * recovery email, the token_hash link and the password update are only exercised on a real project.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET as confirm } from "@/app/auth/confirm/route";
import { sendEmployeePasswordReset } from "@/lib/admin-actions";
import { requireRecoverySession } from "@/lib/auth";
import { requestPasswordReset, setNewPassword } from "@/lib/password-actions";
import { RESET_SENT } from "@/lib/password-view";
import { createClient } from "@/lib/supabase/server";

const ID = "4b7c3a6e-1f2d-4c8b-9a0e-5d6f7a8b9c0d";

function fake(opts: { sub?: string | null; employee?: { role: "admin" | "staff" } | null; resetError?: boolean; verifyError?: boolean; updateError?: string; employees?: unknown } = {}) {
  const calls = { reset: [] as unknown[], verify: [] as unknown[], update: [] as unknown[], signOut: 0, rpc: [] as string[] };
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: opts.employee === null ? null : { id: "e1", display_name: "Ana", role: opts.employee?.role ?? "staff" }, error: null }),
  };
  vi.mocked(createClient).mockResolvedValue({
    auth: {
      getClaims: async () => (opts.sub === null ? { data: null, error: null } : { data: { claims: { sub: opts.sub ?? "user-1" } }, error: null }),
      resetPasswordForEmail: async (...args: unknown[]) => (calls.reset.push(args), { data: {}, error: opts.resetError ? { message: "x" } : null }),
      verifyOtp: async (args: unknown) => (calls.verify.push(args), { data: {}, error: opts.verifyError ? { message: "expired" } : null }),
      updateUser: async (args: unknown) => (calls.update.push(args), { data: {}, error: opts.updateError ? { message: opts.updateError, code: opts.updateError } : null }),
      signOut: async () => ((calls.signOut += 1), { error: null }),
    },
    from: () => query,
    rpc: async (name: string) => (calls.rpc.push(name), { data: opts.employees ?? [], error: null }),
  } as never);
  return calls;
}

async function redirectedTo(run: () => Promise<unknown>) {
  try {
    await run();
    return null;
  } catch (e) {
    const digest = (e as { digest?: string }).digest;
    if (digest?.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    throw e;
  }
}
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("asking for a reset link [mocked]", () => {
  it("answers the same way for a bad address, an unknown one and a provider error", async () => {
    let calls = fake();
    expect(await requestPasswordReset(null, form({ email: "nu-e-email" }))).toEqual({ message: RESET_SENT });
    expect(calls.reset).toEqual([]);
    expect(await requestPasswordReset(null, form({ email: " Ana@Exemplu.ro " }))).toEqual({ message: RESET_SENT });
    expect(calls.reset).toEqual([["ana@exemplu.ro"]]);
    calls = fake({ resetError: true });
    expect(await requestPasswordReset(null, form({ email: "ana@exemplu.ro" }))).toEqual({ message: RESET_SENT });
  });
});

describe("the link in the email [mocked]", () => {
  const get = (q: string) => confirm(new Request(`http://localhost:3000/auth/confirm${q}`) as never);
  const where = (r: Response) => new URL(r.headers.get("location") ?? "http://x/none").pathname + new URL(r.headers.get("location") ?? "http://x/none").search;

  it("accepts only a recovery token and always lands on the new-password page", async () => {
    const calls = fake();
    expect(where(await get("?token_hash=abc&type=recovery&next=https://evil.example"))).toBe("/login/parola-noua");
    expect(calls.verify).toEqual([{ type: "recovery", token_hash: "abc" }]);
  });

  it("sends anything else back to the login page with a link error, without verifying", async () => {
    const calls = fake();
    for (const q of ["", "?type=recovery", "?token_hash=abc&type=signup", "?token_hash=abc&type=magiclink"]) {
      expect(where(await get(q)), q).toBe("/login?eroare=link");
    }
    expect(calls.verify).toEqual([]);
    fake({ verifyError: true });
    expect(where(await get("?token_hash=abc&type=recovery"))).toBe("/login?eroare=link");
  });
});

describe("setting the new password [mocked]", () => {
  it("needs the session from the link", async () => {
    const calls = fake({ sub: null });
    expect(await redirectedTo(() => setNewPassword(null, form({ password: "parola-noua-1", confirm: "parola-noua-1" })))).toBe("/login?eroare=link");
    expect(calls.update).toEqual([]);
  });

  it("checks length and confirmation before Supabase, and explains a weak password", async () => {
    const calls = fake();
    expect(await setNewPassword(null, form({ password: "scurta", confirm: "scurta" }))).toHaveProperty("error");
    expect(await setNewPassword(null, form({ password: "parola-noua-1", confirm: "alta-parola-1" }))).toHaveProperty("error");
    expect(calls.update).toEqual([]);
    fake({ updateError: "weak_password" });
    expect(await setNewPassword(null, form({ password: "parola-noua-1", confirm: "parola-noua-1" }))).toMatchObject({ error: expect.stringContaining("simplă") });
  });

  it("sends an employee to their page and signs out an account that is not an active employee", async () => {
    let calls = fake({ employee: { role: "admin" } });
    expect(await redirectedTo(() => setNewPassword(null, form({ password: "parola-noua-1", confirm: "parola-noua-1" })))).toBe("/admin");
    expect(calls.update).toEqual([{ password: "parola-noua-1" }]);
    calls = fake({ employee: null });
    expect(await redirectedTo(() => setNewPassword(null, form({ password: "parola-noua-1", confirm: "parola-noua-1" })))).toBe("/login");
    expect(calls.signOut).toBe(1);
  });
});

describe("owner sends a reset link to an employee [mocked]", () => {
  it("is owner-only and uses the address stored for that employee, never one from the browser", async () => {
    let calls = fake({ employee: { role: "staff" } });
    expect(await redirectedTo(() => sendEmployeePasswordReset({ employeeId: ID }))).toBe("/staff");
    expect(calls.reset).toEqual([]);

    calls = fake({ employee: { role: "admin" }, employees: [{ id: ID, email: "ana@exemplu.ro", status: "active" }] });
    expect(await sendEmployeePasswordReset({ employeeId: ID })).toMatchObject({ ok: true });
    expect(calls.reset).toEqual([["ana@exemplu.ro"]]);

    calls = fake({ employee: { role: "admin" }, employees: [{ id: ID, email: null, status: "active" }] });
    expect(await sendEmployeePasswordReset({ employeeId: ID })).toMatchObject({ ok: false });
    expect(await sendEmployeePasswordReset({ employeeId: "x" })).toMatchObject({ ok: false });
    expect(calls.reset).toEqual([]);
  });
});

describe("opening the new-password page [mocked]", () => {
  it("sends a visitor without the session from the link back to /login, and lets a session through", async () => {
    fake({ sub: null });
    expect(await redirectedTo(() => requireRecoverySession())).toBe("/login?eroare=link");
    fake();
    expect(await redirectedTo(() => requireRecoverySession())).toBeNull();
  });
});
