/**
 * MOCKED tests for the staff password reset (Phase 8A, hardened in HIGH-03). Supabase Auth is an in-memory
 * fake and the cookie jar is a Map: the recovery email, the token_hash link and Supabase's own checks are
 * only exercised on a real project (tests/integration/password-recovery.test.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { cookies } from "next/headers";
import { sendEmployeePasswordReset } from "@/lib/admin-actions";
import { requireEmployee, requireRecoverySession } from "@/lib/auth";
import { confirmRecovery, requestPasswordReset, setNewPassword } from "@/lib/password-actions";
import { recoveryTokenFromHash, RESET_SENT } from "@/lib/password-view";
import { RECOVERY_COOKIE, signRecoveryProof } from "@/lib/recovery-proof";
import { previewCard } from "@/lib/staff-actions";
import { createClient } from "@/lib/supabase/server";

const ID = "4b7c3a6e-1f2d-4c8b-9a0e-5d6f7a8b9c0d";
const TOKEN = "a".repeat(56);
const SECRET = "test-only-recovery-secret-0123456789abcdef";
const LINK_ERROR = "/login?eroare=link";
const nowSec = () => Math.floor(Date.now() / 1000);
const otp = (ageSeconds = 30) => [{ method: "otp", timestamp: nowSec() - ageSeconds }];

type Amr = { method: string; timestamp: number }[];
type Opts = {
  sub?: string | null;
  sid?: string;
  amr?: Amr;
  employee?: { role: "admin" | "staff"; status?: "active" | "disabled" } | null;
  resetError?: boolean;
  verifyError?: string;
  updateError?: string;
  updateThrows?: boolean;
  signOutFails?: boolean;
  employees?: unknown;
};

// The browser's cookie jar, as next/headers cookies() shows it to the server.
const jar = new Map<string, { value: string; options?: Record<string, unknown> }>();
const cookieStore = {
  get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
  set: (name: string, value: string, options?: Record<string, unknown>) => void jar.set(name, { value, options }),
  delete: (name: string) => void jar.delete(name),
};

function fake(opts: Opts = {}) {
  const calls = { reset: [] as unknown[], verify: [] as unknown[], update: [] as unknown[], signOut: 0, signOutScopes: [] as string[], rpc: [] as string[] };
  const sub = opts.sub === undefined ? "user-1" : opts.sub;
  const sid = opts.sid ?? "session-1";
  const amr = opts.amr ?? [{ method: "password", timestamp: nowSec() - 60 }];
  const filters: Record<string, unknown> = {};
  const query = {
    select: () => query,
    eq: (column: string, value: unknown) => ((filters[column] = value), query),
    // Like the database (RLS since migration 1400): the own row comes back only when the filters match it
    // and the session's current sign-in is a password (Supabase orders amr most recent first).
    maybeSingle: async () => {
      const row = employeeRow();
      const passwordNow = amr[0]?.method === "password";
      return { data: row && passwordNow && (filters.status === undefined || filters.status === row.status) ? row : null, error: null };
    },
  };
  function employeeRow() {
    const e = opts.employee === undefined ? { role: "staff" as const } : opts.employee;
    return e && { id: "e1", display_name: "Ana", role: e.role, status: e.status ?? "active" };
  }
  const claims = sub === null ? null : { sub, session_id: sid, amr };
  vi.mocked(createClient).mockResolvedValue({
    auth: {
      getClaims: async () => ({ data: claims && { claims }, error: null }),
      resetPasswordForEmail: async (...args: unknown[]) => (calls.reset.push(args), { data: {}, error: opts.resetError ? { message: "x" } : null }),
      verifyOtp: async (args: unknown) => {
        calls.verify.push(args);
        if (opts.verifyError) return { data: { session: null, user: null }, error: { message: opts.verifyError, code: opts.verifyError } };
        return { data: { session: { access_token: "jwt" }, user: { id: sub } }, error: null };
      },
      updateUser: async (args: unknown) => {
        calls.update.push(args);
        if (opts.updateThrows) throw new Error("network down");
        return { data: {}, error: opts.updateError ? { message: opts.updateError, code: opts.updateError } : null };
      },
      signOut: async (o?: { scope?: string }) => {
        calls.signOut += 1;
        calls.signOutScopes.push(o?.scope ?? "global");
        return { error: opts.signOutFails && o?.scope !== "local" ? { message: "fetch failed", name: "AuthRetryableFetchError" } : null };
      },
    },
    from: () => query,
    rpc: async (name: string) => {
      calls.rpc.push(name);
      // The narrow check for the recovery flow: only whether the caller is an active employee.
      if (name === "current_user_is_active_employee") return { data: employeeRow()?.status === "active", error: null };
      return { data: opts.employees ?? [], error: null };
    },
  } as never);
  return calls;
}

/** The proof cookie the app sets after a verified recovery token, for this user and session. */
function giveProof(sub = "user-1", sid = "session-1", now = Date.now()) {
  jar.set(RECOVERY_COOKIE, { value: signRecoveryProof({ sub, sid }, now)! });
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
const newPassword = () => setNewPassword(null, form({ password: "parola-noua-1", confirm: "parola-noua-1" }));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("RECOVERY_PROOF_SECRET", SECRET);
  jar.clear();
  vi.mocked(cookies).mockResolvedValue(cookieStore as never);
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
  it("reads the token only from the address fragment, never sent to the server, and only for type=recovery", () => {
    expect(recoveryTokenFromHash(`#token_hash=${TOKEN}&type=recovery`)).toBe(TOKEN);
    expect(recoveryTokenFromHash(`#token_hash=pkce_${TOKEN}&type=recovery`)).toBe(`pkce_${TOKEN}`);
    for (const hash of ["", "#", `#token_hash=${TOKEN}`, `#token_hash=${TOKEN}&type=signup`, "#token_hash=<script>&type=recovery", `#token_hash=${"a".repeat(300)}&type=recovery`]) {
      expect(recoveryTokenFromHash(hash), hash).toBeNull();
    }
  });

  it("verifies the token only when the user presses Continue, then sets the signed proof for that user and session", async () => {
    const calls = fake({ amr: otp(1) });
    expect(await redirectedTo(() => confirmRecovery(form({ token_hash: TOKEN, type: "recovery" })))).toBe("/login/parola-noua");
    expect(calls.verify).toEqual([{ type: "recovery", token_hash: TOKEN }]);
    const cookie = jar.get(RECOVERY_COOKIE)!;
    expect(cookie.options).toEqual({ httpOnly: true, secure: false, sameSite: "lax", path: "/", maxAge: 900 });
    // Bound to the session that verified the token: the same value is refused for another session.
    fake({ amr: otp(1) });
    expect(await redirectedTo(() => requireRecoverySession())).toBeNull();
    fake({ amr: otp(1), sid: "session-2" });
    expect(await redirectedTo(() => requireRecoverySession())).toBe(LINK_ERROR);
  });

  it("marks the proof cookie Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    fake({ amr: otp(1) });
    await redirectedTo(() => confirmRecovery(form({ token_hash: TOKEN, type: "recovery" })));
    expect(jar.get(RECOVERY_COOKIE)?.options).toMatchObject({ secure: true, httpOnly: true });
  });

  it("refuses a missing, malformed or other kind of token without asking Supabase", async () => {
    const calls = fake();
    const forms: Record<string, string>[] = [{}, { type: "recovery" }, { token_hash: TOKEN }, { token_hash: TOKEN, type: "signup" }, { token_hash: "x y", type: "recovery" }];
    for (const f of forms) {
      expect(await redirectedTo(() => confirmRecovery(form(f))), JSON.stringify(f)).toBe(LINK_ERROR);
    }
    expect(calls.verify).toEqual([]);
    expect(jar.has(RECOVERY_COOKIE)).toBe(false);
  });

  it("sets no proof when Supabase refuses the token: expired, already used, or too many attempts", async () => {
    for (const code of ["otp_expired", "over_request_rate_limit", "unexpected_failure"]) {
      const calls = fake({ verifyError: code });
      expect(await redirectedTo(() => confirmRecovery(form({ token_hash: TOKEN, type: "recovery" }))), code).toBe(LINK_ERROR);
      expect(calls.verify).toHaveLength(1);
      expect(jar.has(RECOVERY_COOKIE)).toBe(false);
    }
  });

  it("gives no proof to an account without an active employee, and signs it out", async () => {
    for (const employee of [null, { role: "staff" as const, status: "disabled" as const }]) {
      const calls = fake({ amr: otp(1), employee });
      expect(await redirectedTo(() => confirmRecovery(form({ token_hash: TOKEN, type: "recovery" })))).toBe(LINK_ERROR);
      expect(calls.signOut).toBe(1);
      expect(jar.has(RECOVERY_COOKIE)).toBe(false);
    }
  });

  it("fails closed without the server secret: no proof, signed out", async () => {
    vi.stubEnv("RECOVERY_PROOF_SECRET", "");
    const calls = fake({ amr: otp(1) });
    expect(await redirectedTo(() => confirmRecovery(form({ token_hash: TOKEN, type: "recovery" })))).toBe(LINK_ERROR);
    expect(calls.signOut).toBe(1);
    expect(jar.has(RECOVERY_COOKIE)).toBe(false);
  });
});

// Every way in which a session is not a fresh recovery of an active employee, with what it carries.
const refused: [string, Opts, () => void][] = [
  ["no session", { sub: null }, () => giveProof()],
  ["a normal password session", { amr: [{ method: "password", timestamp: nowSec() - 30 }] }, () => {}],
  ["a password session holding a proof for its own user and session", { amr: [{ method: "password", timestamp: nowSec() - 30 }] }, () => giveProof()],
  ["an OTP session that did not go through recovery (no proof)", { amr: otp() }, () => {}],
  ["a magic-link session (no proof)", { amr: [{ method: "magiclink", timestamp: nowSec() - 30 }] }, () => {}],
  ["a tampered proof", { amr: otp() }, () => jar.set(RECOVERY_COOKIE, { value: signRecoveryProof({ sub: "user-1", sid: "session-1" })!.replace(/.$/, (c) => (c === "A" ? "B" : "A")) })],
  ["an unsigned proof", { amr: otp() }, () => jar.set(RECOVERY_COOKIE, { value: "user-1" })],
  ["an expired proof", { amr: otp() }, () => giveProof("user-1", "session-1", Date.now() - 16 * 60_000)],
  ["a proof of another user", { amr: otp() }, () => giveProof("user-2")],
  ["a proof of another session (the one that verified the token)", { amr: otp(), sid: "session-2" }, () => giveProof()],
  ["a recovery older than 15 minutes", { amr: otp(16 * 60) }, () => giveProof()],
  ["an account without an employee", { amr: otp(), employee: null }, () => giveProof()],
  ["a disabled employee", { amr: otp(), employee: { role: "staff", status: "disabled" } }, () => giveProof()],
];

describe("opening the new-password page [mocked]", () => {
  it.each(refused)("sends %s back to the login page with the link error", async (_name, opts, setup) => {
    fake(opts);
    setup();
    expect(await redirectedTo(() => requireRecoverySession())).toBe(LINK_ERROR);
  });

  it("shows the form to a fresh recovery of an active employee with the proof", async () => {
    fake({ amr: otp() });
    giveProof();
    expect(await redirectedTo(() => requireRecoverySession())).toBeNull();
  });
});

describe("setting the new password [mocked]", () => {
  it.each(refused)("does not change the password for %s, and never continues to /staff or /admin", async (_name, opts, setup) => {
    const calls = fake(opts);
    setup();
    expect(await redirectedTo(newPassword)).toBe(LINK_ERROR);
    expect(calls.update).toEqual([]);
  });

  it("checks length and confirmation before Supabase", async () => {
    const calls = fake({ amr: otp() });
    giveProof();
    expect(await setNewPassword(null, form({ password: "scurta", confirm: "scurta" }))).toEqual({ error: "Parola trebuie să aibă între 10 și 72 de caractere." });
    expect(await setNewPassword(null, form({ password: "parola-noua-1", confirm: "alta-parola-1" }))).toEqual({ error: "Parolele nu sunt identice." });
    expect(calls.update).toEqual([]);
  });

  it("changes the password, removes the proof, signs out and asks for a sign-in with the new password", async () => {
    const calls = fake({ amr: otp(), employee: { role: "admin" } });
    giveProof();
    expect(await redirectedTo(newPassword)).toBe("/login?parola=schimbata");
    expect(calls.update).toEqual([{ password: "parola-noua-1" }]);
    expect(calls.signOut).toBe(1);
    expect(jar.has(RECOVERY_COOKIE)).toBe(false);
    // A second submit (another tab, a double click) finds no proof and changes nothing.
    const again = fake({ amr: otp(), employee: { role: "admin" } });
    expect(await redirectedTo(newPassword)).toBe(LINK_ERROR);
    expect(again.update).toEqual([]);
  });

  it("still signs this browser out when Supabase cannot be reached to end the session everywhere", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const calls = fake({ amr: otp(), signOutFails: true });
    giveProof();
    expect(await redirectedTo(newPassword)).toBe("/login?parola=schimbata");
    expect(calls.update).toHaveLength(1);
    expect(calls.signOutScopes).toEqual(["global", "local"]);
    expect(jar.has(RECOVERY_COOKIE)).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(error.mock.calls)).not.toContain("parola-noua-1");
  });

  it("explains Supabase's refusals and stays on the form, without signing in anywhere", async () => {
    const cases: [Opts, string][] = [
      [{ updateError: "weak_password" }, "Parola e prea simplă. Alege una mai lungă, greu de ghicit."],
      [{ updateError: "same_password" }, "Alege o parolă diferită de cea veche."],
      [{ updateError: "over_request_rate_limit" }, "Prea multe încercări. Așteaptă câteva minute și încearcă din nou."],
      [{ updateError: "session_not_found" }, "Parola nu a putut fi schimbată. Cere un link nou."],
      [{ updateThrows: true }, "Parola nu a putut fi schimbată. Cere un link nou."],
    ];
    for (const [opts, error] of cases) {
      const calls = fake({ amr: otp(), ...opts });
      giveProof();
      expect(await newPassword(), JSON.stringify(opts)).toEqual({ error });
      expect(calls.update).toHaveLength(1);
      expect(calls.signOut).toBe(0);
    }
  });
});

describe("a recovery session is only for the new password [mocked]", () => {
  it("gets no staff or owner page and no staff action, even with a valid proof", async () => {
    for (const role of ["staff", "admin"] as const) {
      const calls = fake({ amr: otp(), employee: { role } });
      giveProof();
      expect(await redirectedTo(() => requireRecoverySession())).toBeNull(); // the new-password form opens
      expect(await redirectedTo(() => requireEmployee(["admin", "staff"]))).toBe("/login");
      expect(await redirectedTo(() => previewCard("ab12".repeat(16)))).toBe("/login");
      expect(calls.rpc.filter((n) => n !== "current_user_is_active_employee")).toEqual([]);
    }
  });
});

describe("owner sends a reset link to an employee [mocked]", () => {
  it("is owner-only and uses the address stored for that employee, never one from the browser", async () => {
    let calls = fake({ employee: { role: "staff" } });
    expect(await redirectedTo(() => sendEmployeePasswordReset({ employeeId: ID }))).toBe("/staff");
    expect(calls.reset).toEqual([]);

    calls = fake({ employee: { role: "admin" }, employees: [{ id: ID, email: "ana@exemplu.ro", status: "active" }] });
    expect(await sendEmployeePasswordReset({ employeeId: ID, email: "atacator@exemplu.ro" } as never)).toMatchObject({ ok: true });
    expect(calls.reset).toEqual([["ana@exemplu.ro"]]);

    calls = fake({ employee: { role: "admin" }, employees: [{ id: ID, email: null, status: "active" }] });
    expect(await sendEmployeePasswordReset({ employeeId: ID })).toMatchObject({ ok: false });
    expect(await sendEmployeePasswordReset({ employeeId: "x" })).toMatchObject({ ok: false });
    expect(calls.reset).toEqual([]);
  });

  it("sends no link to a disabled employee", async () => {
    const calls = fake({ employee: { role: "admin" }, employees: [{ id: ID, email: "ana@exemplu.ro", status: "disabled" }] });
    expect(await sendEmployeePasswordReset({ employeeId: ID })).toMatchObject({ ok: false });
    expect(calls.reset).toEqual([]);
  });
});
