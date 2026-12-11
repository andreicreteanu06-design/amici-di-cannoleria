/**
 * MOCKED tests for the owner dashboard actions and views: Supabase is an in-memory fake.
 * The admin_* database functions themselves run for real in tests/db/admin.test.ts.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// the reversal list is a client component; only useRouter is replaced, redirect() stays real
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ refresh: vi.fn() }) }));

import { BarChart } from "@/components/admin/bar-chart";
import { fmtDateTime, LifecycleCard } from "@/components/admin/ui";
import { CustomerLedger } from "@/components/admin/customer-ledger";
import { AnalyticsView } from "@/components/admin/views";
import {
  provisionEmployee,
  reverseTransaction,
  rotateCustomerQr,
  saveProgram,
  saveReward,
  setCustomerStatus,
  setEmployeeStatus,
  setProgramStatus,
  setRewardActive,
} from "@/lib/admin-actions";
import type { AdminProgram } from "@/lib/admin-view";
import { adminMessage, bucharestDay, canReverse, programSteps, reversalNote } from "@/lib/admin-view";
import { createClient } from "@/lib/supabase/server";

const ID = "4b7c3a6e-1f2d-4c8b-9a0e-5d6f7a8b9c0d";

function fakeSupabase(opts: { sub?: string | null; role?: "admin" | "staff" | null; rpcError?: string; rpcData?: unknown; cardId?: string | null } = {}) {
  const rpc: [string, Record<string, unknown>][] = [];
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: opts.role === null ? null : { id: "e1", display_name: "Proprietar", role: opts.role ?? "admin" }, error: null }),
  };
  const cardQuery = {
    eq: () => cardQuery,
    maybeSingle: async () => ({ data: opts.cardId === null ? null : { id: opts.cardId ?? "card-1" }, error: null }),
  };
  vi.mocked(createClient).mockResolvedValue({
    auth: { getClaims: async () => (opts.sub === null ? { data: null, error: null } : { data: { claims: { sub: "user-1", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 60 }] } }, error: null }) },
    from: (table: string) =>
      table === "loyalty_cards"
        ? { select: () => cardQuery, eq: () => cardQuery }
        : query,
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpc.push([name, args]);
      return opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: opts.rpcData ?? null, error: null };
    },
  } as never);
  return rpc;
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
const programForm = (o: Partial<Record<string, string>> = {}) =>
  form({ name: "Amici", stamp_threshold: "", min_receipt_amount: "", expiry_days: "", min_minutes: "", signup_bonus: "", expected_updated_at: "", ...o } as Record<string, string>);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("owner-only access [mocked]", () => {
  it("sends anonymous visitors to /login and staff to /staff, without calling the database", async () => {
    for (const [opts, where] of [
      [{ sub: null }, "/login"],
      [{ role: null }, "/login"],
      [{ role: "staff" as const }, "/staff"],
    ] as const) {
      const rpc = fakeSupabase(opts);
      expect(await redirectedTo(() => saveProgram(null, programForm({ stamp_threshold: "8" })))).toBe(where);
      expect(await redirectedTo(() => setProgramStatus({ action: "pause", expected_updated_at: "x" }))).toBe(where);
      expect(await redirectedTo(() => setRewardActive({ id: ID, active: false }))).toBe(where);
      expect(await redirectedTo(() => setEmployeeStatus({ id: ID, status: "disabled" }))).toBe(where);
      expect(rpc).toEqual([]);
    }
  });

  it("sends the owner to /login when the database says the account is no longer an active owner", async () => {
    fakeSupabase({ rpcError: "not_authorized" });
    expect(await redirectedTo(() => setRewardActive({ id: ID, active: false }))).toBe("/login");
  });
});

describe("program [mocked]", () => {
  it("passes empty rules as NULL (not used) and never chooses a value", async () => {
    const rpc = fakeSupabase({ rpcData: { id: ID } });
    await saveProgram(null, programForm({ stamp_threshold: "8", min_receipt_amount: "25,50" }));
    expect(rpc[0]).toEqual([
      "admin_save_program",
      { p_name: "Amici", p_stamp_threshold: 8, p_min_receipt_amount: 25.5, p_expiry_days: null, p_min_minutes: null, p_signup_bonus_stamps: null, p_expected_updated_at: null },
    ]);
  });

  it("rejects invalid values before the database and explains database refusals", async () => {
    const rpc = fakeSupabase();
    for (const bad of [{ stamp_threshold: "0" }, { stamp_threshold: "2.5" }, { min_receipt_amount: "-1" }, { expiry_days: "abc" }, { name: "" }]) {
      expect(await saveProgram(null, programForm(bad))).toMatchObject({ ok: false, message: adminMessage("invalid_program") });
    }
    expect(rpc).toEqual([]);
    fakeSupabase({ rpcError: "program_needs_reward" });
    expect(await setProgramStatus({ action: "approve_and_activate", expected_updated_at: "2026-11-28T10:00:00Z" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("recompensă activă"),
    });
    expect(await setProgramStatus({ action: "delete" as never, expected_updated_at: "x" })).toMatchObject({ ok: false });
  });
});

describe("rewards and employees [mocked]", () => {
  it("sends reward validity as whole Bucharest days (end exclusive) and validates cost", async () => {
    const rpc = fakeSupabase();
    await saveReward(null, form({ id: "", name: "Cannolo", description: "", required_stamps: "8", valid_from: "2026-07-01", valid_until: "2026-07-31" }));
    expect(rpc[0][1]).toMatchObject({ p_reward_id: null, p_required_stamps: 8, p_valid_from: "2026-06-30T21:00:00.000Z", p_valid_until: "2026-07-31T21:00:00.000Z" });
    await saveReward(null, form({ id: "", name: "Iarna", description: "", required_stamps: "8", valid_from: "2026-01-10", valid_until: "" }));
    expect(rpc[1][1]).toMatchObject({ p_valid_from: "2026-01-09T22:00:00.000Z", p_valid_until: null });
    expect(await saveReward(null, form({ id: "", name: "X", description: "", required_stamps: "", valid_from: "", valid_until: "" }))).toMatchObject({ ok: false });
    expect(rpc).toHaveLength(2);
  });

  it("validates employee provisioning and explains why an account cannot be linked", async () => {
    const rpc = fakeSupabase();
    expect(await provisionEmployee(null, form({ email: "nu-e-email", display_name: "Ana", role: "staff" }))).toMatchObject({ ok: false });
    expect(await provisionEmployee(null, form({ email: "ana@exemplu.ro", display_name: "Ana", role: "owner" }))).toMatchObject({ ok: false });
    expect(rpc).toEqual([]);
    fakeSupabase({ rpcError: "employee_is_customer" });
    expect(await provisionEmployee(null, form({ email: "ana@exemplu.ro", display_name: "Ana", role: "staff" }))).toMatchObject({
      message: expect.stringContaining("aparține unui client"),
    });
  });
});

describe("views", () => {
  const program = (o: Partial<AdminProgram>): AdminProgram => ({
    id: ID,
    name: "Amici di Cannoleria",
    status: "draft",
    stamp_threshold: null,
    min_receipt_amount: null,
    stamp_inactivity_expiry_days: null,
    min_minutes_between_stamps: null,
    signup_bonus_stamps: null,
    approved_by: null,
    approved_at: null,
    updated_at: "2026-11-28T10:00:00Z",
    active_rewards: 0,
    ...o,
  });

  it("walks the lifecycle and names the next missing step", () => {
    expect(programSteps(null).map((s) => s.done)).toEqual([false, false, false, false, false]);
    expect(programSteps(program({ stamp_threshold: 8 })).map((s) => s.done)).toEqual([true, true, false, false, false]);
    expect(renderToStaticMarkup(createElement(LifecycleCard, { program: program({ stamp_threshold: 8 }) }))).toContain("cel puțin o recompensă activă");
    expect(renderToStaticMarkup(createElement(LifecycleCard, { program: null }))).toContain("Neconfigurat");
    const live = program({ stamp_threshold: 8, active_rewards: 1, approved_at: "2026-11-28T10:00:00Z", approved_by: "Ana", status: "active" });
    expect(programSteps(live).every((s) => s.done)).toBe(true);
  });

  it("shows an empty chart honestly and computes Bucharest days across midnight", () => {
    expect(renderToStaticMarkup(createElement(BarChart, { title: "Ștampile", unit: "ștampile", days: [{ day: "2026-03-01", value: 0 }] }))).toContain(
      "Nicio înregistrare",
    );
    expect(bucharestDay(new Date("2026-03-01T22:30:00Z"))).toBe("2026-03-02");
    expect(renderToStaticMarkup(createElement(AnalyticsView, { data: null, preset: 30, from: "2026-01-01", to: "2026-01-30", today: "2026-01-30" }))).toContain(
      "cel mult un an",
    );
  });

  it("shows ledger times in Bucharest across both changes of the clock", () => {
    // 28 Mar 2027: 03:00 becomes 04:00 (EET to EEST). 31 Oct 2027: 04:00 becomes 03:00 again.
    expect(fmtDateTime("2027-03-28T00:30:00Z")).toMatch(/28 mar\.? 2027.*02:30/);
    expect(fmtDateTime("2027-03-28T01:30:00Z")).toMatch(/28 mar\.? 2027.*04:30/);
    expect(fmtDateTime("2027-10-31T00:30:00Z")).toMatch(/31 oct\.? 2027.*03:30/);
    expect(fmtDateTime("2027-10-31T01:30:00Z")).toMatch(/31 oct\.? 2027.*03:30/);
    // A day of expiry is 24 hours: 30 days after a visit at 18:00 on 20 March, across the change, is 19:00 local.
    expect(fmtDateTime(new Date(Date.parse("2027-03-20T16:00:00Z") + 30 * 86_400_000).toISOString())).toMatch(/19 apr\.? 2027.*19:00/);
  });
});

describe("customer status and QR rotation by the owner [mocked]", () => {
  it("keeps staff and visitors out without calling the database", async () => {
    for (const [opts, where] of [
      [{ role: "staff" as const }, "/staff"],
      [{ sub: null }, "/login"],
    ] as const) {
      const rpc = fakeSupabase(opts);
      expect(await redirectedTo(() => setCustomerStatus({ customerId: ID, status: "blocked", reason: "motiv" }))).toBe(where);
      expect(await redirectedTo(() => rotateCustomerQr({ customerId: ID }))).toBe(where);
      expect(rpc).toEqual([]);
    }
  });

  it("validates before the database: a real id, a known status, a reason to block", async () => {
    const rpc = fakeSupabase();
    for (const bad of [
      { customerId: "x", status: "blocked", reason: "motiv" },
      { customerId: ID, status: "deleted", reason: "motiv" },
      { customerId: ID, status: "blocked", reason: "  " },
    ]) {
      expect(await setCustomerStatus(bad as never)).toMatchObject({ ok: false });
    }
    expect(await rotateCustomerQr({ customerId: "x" })).toMatchObject({ ok: false });
    expect(rpc).toEqual([]);
  });

  it("blocks with the trimmed reason and unblocks without one", async () => {
    const rpc = fakeSupabase({ rpcData: { status: "blocked" } });
    expect(await setCustomerStatus({ customerId: ID, status: "blocked", reason: "  card pierdut " })).toMatchObject({ ok: true });
    expect(await setCustomerStatus({ customerId: ID, status: "active", reason: "" })).toMatchObject({ ok: true });
    expect(rpc).toEqual([
      ["admin_set_customer_status", { p_customer_id: ID, p_status: "blocked", p_reason: "card pierdut" }],
      ["admin_set_customer_status", { p_customer_id: ID, p_status: "active", p_reason: null }],
    ]);
  });

  it("rotates the customer's active card found on the server and explains a repeat", async () => {
    const rpc = fakeSupabase({ cardId: "card-7" });
    expect(await rotateCustomerQr({ customerId: ID })).toMatchObject({ ok: true });
    expect(rpc).toEqual([["rotate_card_qr_token", { p_card_id: "card-7" }]]);
    fakeSupabase({ rpcError: "rotation_too_soon" });
    expect(await rotateCustomerQr({ customerId: ID })).toMatchObject({ ok: false, message: expect.stringContaining("minut") });
    fakeSupabase({ cardId: null });
    expect(await rotateCustomerQr({ customerId: ID })).toMatchObject({ ok: false });
  });
});

describe("transaction reversal by the owner [mocked]", () => {
  const KEY = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
  const input = { transactionId: ID, reason: "Client greșit", key: KEY };

  it("keeps staff and visitors out without calling the database", async () => {
    for (const [opts, where] of [
      [{ role: "staff" as const }, "/staff"],
      [{ sub: null }, "/login"],
    ] as const) {
      const rpc = fakeSupabase(opts);
      expect(await redirectedTo(() => reverseTransaction(input))).toBe(where);
      expect(rpc).toEqual([]);
    }
  });

  it("sends a refused or disabled owner (database not_authorized) to sign-in", async () => {
    fakeSupabase({ rpcError: "not_authorized" });
    expect(await redirectedTo(() => reverseTransaction(input))).toBe("/login");
  });

  it("validates before the database: real ids and a reason of 3-300 characters", async () => {
    const rpc = fakeSupabase();
    for (const bad of [
      { ...input, transactionId: "x" },
      { ...input, key: "x" },
      { ...input, reason: "  " },
      { ...input, reason: "ab" },
      { ...input, reason: "a".repeat(301) },
    ]) {
      expect(await reverseTransaction(bad)).toMatchObject({ ok: false, message: expect.stringContaining("motiv") });
    }
    expect(rpc).toEqual([]);
  });

  it("calls reverse_stamp_transaction with the trimmed reason and the browser's idempotency key", async () => {
    const rpc = fakeSupabase({ rpcData: { transaction_id: "t2", balance: 0, duplicate: false } });
    expect(await reverseTransaction({ ...input, reason: "  Client greșit " })).toMatchObject({ ok: true, message: expect.stringContaining("anulată") });
    expect(rpc).toEqual([["reverse_stamp_transaction", { p_transaction_id: ID, p_reason: "Client greșit", p_idempotency_key: KEY }]]);
  });

  it("treats a retry with the same key as the same success", async () => {
    fakeSupabase({ rpcData: { transaction_id: "t2", balance: 0, duplicate: true } });
    expect(await reverseTransaction(input)).toMatchObject({ ok: true });
  });

  it("says when an annulment left the balance unchanged (an operation from before the card's last expiry)", async () => {
    fakeSupabase({ rpcData: { transaction_id: "t2", balance: 1, duplicate: false, balance_effect: false } });
    expect((await reverseTransaction(input)).message).toMatch(/Soldul nu s-a schimbat/);
    fakeSupabase({ rpcData: { transaction_id: "t2", balance: 0, duplicate: false, balance_effect: true } });
    expect((await reverseTransaction(input)).message).toMatch(/Soldul s-a recalculat/);
  });

  it("explains every refusal of the database in Romanian", async () => {
    for (const code of ["already_reversed", "not_reversible", "balance_would_be_negative", "transaction_not_found", "reason_required", "idempotency_key_reused"]) {
      fakeSupabase({ rpcError: code });
      const r = await reverseTransaction(input);
      expect(r).toMatchObject({ ok: false });
      expect(r.message).toBe(adminMessage(code));
      expect(r.message).not.toBe(adminMessage("unknown_code"));
    }
  });
});

describe("customer ledger view", () => {
  const tx = (type: string, reversed = false, id = `${type}-${reversed}`) =>
    ({ id, at: "2026-12-08T10:00:00Z", type, delta: type === "redemption" || type === "expiry" || type === "reversal" ? -1 : 1, reason: null, employee: "Ana", reward: null, reversed, before_expiry: false });

  it("allows a reversal only for stamps, signup bonuses and rewards that are not reversed yet", () => {
    expect(["earn", "signup_bonus", "redemption"].map((t) => canReverse(tx(t)))).toEqual([true, true, true]);
    expect(canReverse(tx("earn", true))).toBe(false);
    expect(["reversal", "expiry"].map((t) => canReverse(tx(t)))).toEqual([false, false]);
  });

  it("still allows annulling an operation from before the card's last expiry, and says the balance will not change", () => {
    const old = { ...tx("redemption", false, "old"), before_expiry: true };
    expect(canReverse(old)).toBe(true);
    expect(reversalNote(old)).toMatch(/soldul de acum nu se schimbă/i);
    expect(reversalNote(old)).toMatch(/nu revin/);
    expect(reversalNote(old)).toMatch(/dacă expirarea nu e încă trecută în registru, se trece acum/i); // expired with no visit since
    expect(reversalNote(tx("earn"))).toMatch(/Soldul se recalculează/);
  });

  it("shows a reversal that changed no balance as 0, never as −0", () => {
    const html = renderToStaticMarkup(createElement(CustomerLedger, { transactions: [{ ...tx("reversal"), delta: 0 }] }));
    expect(html).toContain("Corecție fără efect asupra soldului");
    expect(html).toMatch(/>0</);
    expect(html).not.toContain("−0");
  });

  it("shows Anulează on eligible rows only and Anulată on reversed ones", () => {
    const html = renderToStaticMarkup(
      createElement(CustomerLedger, {
        transactions: [tx("earn"), tx("redemption"), tx("earn", true), tx("reversal"), tx("expiry"), tx("signup_bonus")],
      }),
    );
    expect(html.match(/>Anulează</g)).toHaveLength(3);
    expect(html.match(/>Anulată</g)).toHaveLength(1);
  });

  it("shows an empty state", () => {
    expect(renderToStaticMarkup(createElement(CustomerLedger, { transactions: [] }))).toContain("Nicio operație");
  });
});
