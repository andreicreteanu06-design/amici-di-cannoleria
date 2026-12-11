/**
 * MOCKED tests for HIGH-03 (H-1): staff and owner access in the app needs a session whose current sign-in
 * method (the most recent `amr` entry) is a password. The fake database answers with an active owner row
 * whatever the session, so these tests show the app refuses on its own; the database refusal is tested in
 * tests/db/password-session.test.ts, the real claims in tests/integration (hosted).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import {
  provisionEmployee,
  reverseTransaction,
  rotateCustomerQr,
  saveProgram,
  saveReward,
  sendEmployeePasswordReset,
  setCustomerStatus,
  setEmployeeStatus,
  setProgramStatus,
  setRewardActive,
} from "@/lib/admin-actions";
import { getCurrentEmployee, requireEmployee } from "@/lib/auth";
import { awardStamp, findCustomer, previewCard, redeemReward } from "@/lib/staff-actions";
import { createClient } from "@/lib/supabase/server";

const ID = "4b7c3a6e-1f2d-4c8b-9a0e-5d6f7a8b9c0d";
const TOKEN = "ab12".repeat(16);
const NO_AMR = Symbol("no amr");
const t = Math.floor(Date.now() / 1000) - 60;

const PASSWORD_SESSIONS: [string, unknown][] = [
  ["a password sign-in", [{ method: "password", timestamp: t }]],
  ["a password sign-in after an older OTP", [{ method: "password", timestamp: t }, { method: "otp", timestamp: t - 600 }]],
];
const REFUSED_SESSIONS: [string, unknown][] = [
  ["an OTP (recovery link) session", [{ method: "otp", timestamp: t }]],
  ["a magic-link session", [{ method: "magiclink", timestamp: t }]],
  ["a recovery session", [{ method: "recovery", timestamp: t }]],
  ["a token without amr", NO_AMR],
  ["amr = null", null],
  ["an empty amr", []],
  ["amr as plain strings", ["password"]],
  ["an amr entry without a timestamp", [{ method: "password" }]],
  ["an amr timestamp that is text", [{ method: "password", timestamp: String(t) }]],
  ["a password sign-in older than the current OTP", [{ method: "otp", timestamp: t }, { method: "password", timestamp: t - 600 }]],
  ["password listed first but older than the OTP", [{ method: "password", timestamp: t - 600 }, { method: "otp", timestamp: t }]],
  ["password and OTP at the same moment", [{ method: "password", timestamp: t }, { method: "otp", timestamp: t }]],
];

function fake(amr: unknown) {
  const calls = { employeeReads: 0, rpc: [] as string[], reset: 0 };
  const query = {
    select: () => query,
    eq: () => query,
    // An active owner row whatever the session: the app has to refuse by itself.
    maybeSingle: async () => ((calls.employeeReads += 1), { data: { id: "e1", display_name: "Ana", role: "admin" }, error: null }),
  };
  const cardQuery = { eq: () => cardQuery, maybeSingle: async () => ({ data: { id: "card-1" }, error: null }) };
  const claims = { sub: "user-1", session_id: "session-1", aal: "aal1", ...(amr === NO_AMR ? {} : { amr }) };
  vi.mocked(createClient).mockResolvedValue({
    auth: {
      getClaims: async () => ({ data: { claims }, error: null }),
      resetPasswordForEmail: async () => ((calls.reset += 1), { data: {}, error: null }),
    },
    from: (table: string) => (table === "loyalty_cards" ? { select: () => cardQuery } : query),
    rpc: async (name: string) => (calls.rpc.push(name), { data: name === "admin_list_employees" ? [{ id: ID, email: "a@b.ro", status: "active" }] : {}, error: null }),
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

// Every staff and owner Server Action, called directly with valid input (as a crafted POST would).
const ACTIONS: [string, () => Promise<unknown>][] = [
  ["previewCard", () => previewCard(TOKEN)],
  ["findCustomer", () => findCustomer("0722123456")],
  ["awardStamp", () => awardStamp({ via: { kind: "qr", token: TOKEN }, key: ID, receipt: "" })],
  ["redeemReward", () => redeemReward({ token: TOKEN, rewardId: ID, key: ID })],
  ["saveProgram", () => saveProgram(null, form({ name: "Amici", stamp_threshold: "", min_receipt_amount: "", expiry_days: "", min_minutes: "", signup_bonus: "", expected_updated_at: "" }))],
  ["setProgramStatus", () => setProgramStatus({ action: "pause", expected_updated_at: "2026-12-11T10:00:00Z" })],
  ["saveReward", () => saveReward(null, form({ id: "", name: "Cannolo", description: "", required_stamps: "8", valid_from: "", valid_until: "" }))],
  ["setRewardActive", () => setRewardActive({ id: ID, active: false })],
  ["provisionEmployee", () => provisionEmployee(null, form({ email: "ana@exemplu.ro", display_name: "Ana", role: "staff" }))],
  ["setEmployeeStatus", () => setEmployeeStatus({ id: ID, status: "disabled" })],
  ["setCustomerStatus", () => setCustomerStatus({ customerId: ID, status: "blocked", reason: "card pierdut" })],
  ["rotateCustomerQr", () => rotateCustomerQr({ customerId: ID })],
  ["reverseTransaction", () => reverseTransaction({ transactionId: ID, reason: "greșeală", key: ID })],
  ["sendEmployeePasswordReset", () => sendEmployeePasswordReset({ employeeId: ID })],
];

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("staff and owner pages need the current sign-in to be a password [mocked]", () => {
  it.each(PASSWORD_SESSIONS)("let in %s", async (_name, amr) => {
    fake(amr);
    expect(await requireEmployee(["admin", "staff"])).toEqual({ id: "e1", displayName: "Ana", role: "admin" });
  });

  it.each(REFUSED_SESSIONS)("send %s to /login without reading the employee row", async (_name, amr) => {
    const calls = fake(amr);
    expect(await getCurrentEmployee()).toBeNull();
    expect(await redirectedTo(() => requireEmployee(["admin", "staff"]))).toBe("/login");
    expect(calls.employeeReads).toBe(0);
  });
});

describe("staff and owner Server Actions called directly [mocked]", () => {
  it.each(REFUSED_SESSIONS)("refuse every action to %s before any database call", async (_name, amr) => {
    for (const [name, run] of ACTIONS) {
      const calls = fake(amr);
      expect(await redirectedTo(run), name).toBe("/login");
      expect(calls.rpc, name).toEqual([]);
      expect(calls.reset, name).toBe(0);
    }
  });

  it("run for a password session (the database still checks again)", async () => {
    for (const [name, run] of ACTIONS) {
      const calls = fake(PASSWORD_SESSIONS[0][1]);
      expect(await redirectedTo(run), name).toBeNull();
      expect(calls.rpc.length + calls.reset, name).toBeGreaterThan(0);
    }
  });
});
