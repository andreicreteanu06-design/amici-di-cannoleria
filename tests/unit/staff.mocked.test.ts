/**
 * MOCKED tests for the staff dashboard: Supabase is an in-memory fake. They check our
 * decisions (who may call, what is validated, what reaches the database, how errors read).
 * The database functions themselves run for real in tests/db/staff.test.ts.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { ActivityList } from "@/components/staff/activity-list";
import { groupQrToken, normalizeQrToken } from "@/lib/qr-token";
import { awardStamp, findCustomer, previewCard, redeemReward } from "@/lib/staff-actions";
import type { CardSummary, Operation } from "@/lib/staff-view";
import { programBlocker, staffMessage, withBalance } from "@/lib/staff-view";
import { createClient } from "@/lib/supabase/server";

const TOKEN = "ab12".repeat(16);
const KEY = "4b7c3a6e-1f2d-4c8b-9a0e-5d6f7a8b9c0d";
const REWARD = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";

function fakeSupabase(opts: { sub?: string | null; employee?: boolean; rpcError?: string; rpcData?: unknown } = {}) {
  const rpc: [string, Record<string, unknown>][] = [];
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: opts.employee === false ? null : { id: "e1", display_name: "Ana", role: "staff" }, error: null }),
  };
  const client = {
    auth: {
      getClaims: async () =>
        opts.sub === null ? { data: null, error: null } : { data: { claims: { sub: opts.sub ?? "user-1", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 60 }] } }, error: null },
    },
    from: () => query,
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpc.push([name, args]);
      return opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: opts.rpcData ?? null, error: null };
    },
  };
  vi.mocked(createClient).mockResolvedValue(client as never);
  return rpc;
}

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

const summary: CardSummary = {
  customer: { label: "Maria I.", phone_hint: "••• 456" },
  card: { number: "AB12CD34" },
  balance: 4,
  program: { status: "active", name: "Amici", stamp_threshold: 8, min_receipt_amount: "20.00", min_minutes_between_stamps: 30 },
  rewards: [{ id: REWARD, name: "Cannolo", description: null, required_stamps: 5, available: false }],
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("staff access to every action [mocked]", () => {
  it("sends a visitor without a session, and a signed-in user who is not an active employee, to /login without calling the database", async () => {
    for (const opts of [{ sub: null }, { employee: false }]) {
      const rpc = fakeSupabase(opts);
      expect(await redirectedTo(() => previewCard(TOKEN))).toBe("/login");
      expect(await redirectedTo(() => findCustomer("0722123456"))).toBe("/login");
      expect(await redirectedTo(() => awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "" }))).toBe("/login");
      expect(await redirectedTo(() => redeemReward({ token: TOKEN, rewardId: REWARD, key: KEY }))).toBe("/login");
      expect(rpc).toEqual([]);
    }
  });

  it("sends the employee to /login when the database says the session or the account is no longer valid", async () => {
    fakeSupabase({ rpcError: "not_authorized" });
    expect(await redirectedTo(() => previewCard(TOKEN))).toBe("/login");
  });
});

describe("previewCard (scan / typed code) [mocked]", () => {
  it("rejects anything that is not a card code without calling the database", async () => {
    const rpc = fakeSupabase();
    for (const bad of ["", "abc", "g".repeat(64), `${TOKEN}0`, "https://evil.example/?t=" + TOKEN]) {
      expect(await previewCard(bad)).toMatchObject({ ok: false, code: "invalid_token" });
    }
    expect(rpc).toEqual([]);
  });

  it("normalizes a typed or pasted code (spaces, dashes, capitals) and only previews: no stamp is awarded", async () => {
    const rpc = fakeSupabase({ rpcData: summary });
    const typed = groupQrToken(TOKEN).toUpperCase().replaceAll(" ", " - ");
    expect(await previewCard(typed)).toEqual({ ok: true, data: summary });
    expect(rpc).toEqual([["staff_card_preview", { p_qr_token: TOKEN }]]);
  });

  it("explains unknown or rotated codes, blocked cards and blocked customers", async () => {
    for (const code of ["card_not_found", "card_not_active", "customer_not_active"]) {
      fakeSupabase({ rpcError: code });
      const result = await previewCard(TOKEN);
      expect(result).toMatchObject({ ok: false, code, message: staffMessage(code) });
    }
    expect(staffMessage("card_not_found")).toMatch(/cod nou/);
  });
});

describe("findCustomer (lookup by phone) [mocked]", () => {
  it("validates and normalizes the number before the database sees it", async () => {
    const rpc = fakeSupabase({ rpcData: summary });
    expect(await findCustomer("12")).toMatchObject({ ok: false, code: "invalid_phone" });
    expect(await findCustomer("0722 123 456")).toEqual({ ok: true, data: { phone: "+40722123456", summary } });
    expect(rpc).toEqual([["staff_find_customer", { p_phone: "+40722123456" }]]);
  });

  it("returns null for an unknown number and explains the rate limit", async () => {
    fakeSupabase({ rpcData: null });
    expect(await findCustomer("0722123456")).toEqual({ ok: true, data: null });
    fakeSupabase({ rpcError: "lookup_rate_limited" });
    expect(await findCustomer("0722123456")).toMatchObject({ ok: false, message: staffMessage("lookup_rate_limited") });
  });

  it("explains refusals the database returned as { error } instead of opening a card (migration 1200)", async () => {
    for (const code of ["card_not_active", "customer_not_active", "lookup_rate_limited"]) {
      fakeSupabase({ rpcData: { error: code } });
      expect(await findCustomer("0722123456")).toEqual({ ok: false, code, message: staffMessage(code) });
    }
    fakeSupabase({ rpcData: { error: "lookup_rate_limited" } });
    expect(await awardStamp({ via: { kind: "phone", phone: "0722123456" }, key: KEY, receipt: "" })).toMatchObject({
      ok: false,
      code: "lookup_rate_limited",
    });
  });
});

describe("awardStamp [mocked]", () => {
  it("awards a scanned card through award_stamp with the idempotency key and no receipt when none is needed", async () => {
    const rpc = fakeSupabase({ rpcData: { transaction_id: "t1", stamps_awarded: 1, balance: 5, duplicate: false } });
    const result = await awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "" });
    expect(result).toEqual({ ok: true, data: { stampsAwarded: 1, balance: 5, duplicate: false } });
    expect(rpc).toEqual([["award_stamp", { p_qr_token: TOKEN, p_idempotency_key: KEY, p_receipt_amount: null }]]);
  });

  it("awards a phone lookup through award_stamp_by_phone and reads a Romanian decimal receipt", async () => {
    const rpc = fakeSupabase({ rpcData: { stamps_awarded: 1, balance: 1, duplicate: false } });
    await awardStamp({ via: { kind: "phone", phone: "0722123456" }, key: KEY, receipt: "25,50" });
    expect(rpc).toEqual([["award_stamp_by_phone", { p_phone: "+40722123456", p_idempotency_key: KEY, p_receipt_amount: 25.5 }]]);
  });

  it("explains a phone stamp the database refused and returned as { error } (migration 1200)", async () => {
    fakeSupabase({ rpcData: { error: "receipt_below_minimum" } });
    expect(await awardStamp({ via: { kind: "phone", phone: "0722123456" }, key: KEY, receipt: "5" }, summary.program)).toMatchObject({
      ok: false,
      code: "receipt_below_minimum",
      message: "Suma bonului este sub minimul stabilit de proprietar (20 lei).",
    });
    fakeSupabase({ rpcData: { error: "card_not_found" } });
    expect(await awardStamp({ via: { kind: "phone", phone: "0722123456" }, key: KEY, receipt: "" })).toMatchObject({ ok: false, code: "card_not_found" });
    // Any other database error: the server answered and recorded nothing, so the text says exactly that.
    fakeSupabase({ rpcData: { error: "stamp_failed" } });
    expect(await awardStamp({ via: { kind: "phone", phone: "0722123456" }, key: KEY, receipt: "" })).toMatchObject({
      ok: false,
      code: "stamp_failed",
      message: "Ștampila nu a fost înregistrată. Încearcă din nou.",
    });
  });

  it("passes on a repeated request as a duplicate instead of a second stamp", async () => {
    fakeSupabase({ rpcData: { transaction_id: "t1", stamps_awarded: 1, balance: 5, duplicate: true } });
    expect(await awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "" })).toMatchObject({ ok: true, data: { duplicate: true } });
  });

  it("refuses a missing key, a bad code or a bad receipt without calling the database", async () => {
    const rpc = fakeSupabase();
    expect(await awardStamp({ via: { kind: "qr", token: TOKEN }, key: "not-a-uuid", receipt: "" })).toMatchObject({ code: "invalid_input" });
    expect(await awardStamp({ via: { kind: "qr", token: "x" }, key: KEY, receipt: "" })).toMatchObject({ code: "invalid_input" });
    expect(await awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "-3" })).toMatchObject({ code: "invalid_receipt" });
    expect(await awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "12.345" })).toMatchObject({ code: "invalid_receipt" });
    expect(rpc).toEqual([]);
  });

  it("explains the configured rules with the owner's numbers, an inactive program, and unknown failures without claiming nothing happened", async () => {
    fakeSupabase({ rpcError: "receipt_below_minimum" });
    expect(await awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "5" }, summary.program)).toMatchObject({
      message: "Suma bonului este sub minimul stabilit de proprietar (20 lei).",
    });
    fakeSupabase({ rpcError: "stamp_too_soon" });
    expect((await awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "25" }, summary.program)) as { message: string }).toMatchObject({
      message: expect.stringContaining("30 minute"),
    });
    fakeSupabase({ rpcError: "program_not_active" });
    expect(await awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "" })).toMatchObject({ message: expect.stringContaining("proprietarul aprobă") });
    fakeSupabase({ rpcError: "connection reset" });
    expect(await awardStamp({ via: { kind: "qr", token: TOKEN }, key: KEY, receipt: "" })).toMatchObject({
      message: expect.stringContaining("nu se va înregistra de două ori"),
    });
  });
});

describe("redeemReward [mocked]", () => {
  it("needs the scanned code, the reward and a key; reports the redemption reference", async () => {
    const rpc = fakeSupabase({ rpcData: { redemption_id: "r1", redemption_reference: "R-ABC", balance: 0, duplicate: false } });
    expect(await redeemReward({ token: TOKEN, rewardId: REWARD, key: KEY })).toEqual({
      ok: true,
      data: { reference: "R-ABC", balance: 0, duplicate: false },
    });
    expect(rpc).toEqual([["redeem_reward", { p_qr_token: TOKEN, p_reward_id: REWARD, p_idempotency_key: KEY }]]);
    expect(await redeemReward({ token: TOKEN, rewardId: "nope", key: KEY })).toMatchObject({ code: "invalid_input" });
  });

  it("explains insufficient stamps, unavailable rewards and an inactive program", async () => {
    for (const code of ["insufficient_stamps", "reward_not_available", "program_not_active"]) {
      fakeSupabase({ rpcError: code });
      expect(await redeemReward({ token: TOKEN, rewardId: REWARD, key: KEY })).toMatchObject({ ok: false, code });
    }
  });
});

describe("staff view helpers", () => {
  it("accepts only 64-hex codes and groups them for reading", () => {
    expect(normalizeQrToken(` ${TOKEN.toUpperCase()} `)).toBe(TOKEN);
    expect(normalizeQrToken("1234")).toBeNull();
    expect(groupQrToken(TOKEN).split(" ")).toHaveLength(16);
  });

  it("disables stamps and rewards with the reason while the program is a draft or paused", () => {
    expect(programBlocker(null)).toMatch(/în pregătire/);
    expect(programBlocker({ status: "draft", name: null, stamp_threshold: null })).toMatch(/în pregătire/);
    expect(programBlocker({ status: "paused", name: "x", stamp_threshold: 8 })).toMatch(/oprit temporar/);
    expect(programBlocker({ status: "active", name: "x", stamp_threshold: 8 })).toBeNull();
  });

  it("recomputes reward availability after a balance change, never while the program is paused", () => {
    expect(withBalance(summary, 5).rewards[0].available).toBe(true);
    expect(withBalance({ ...summary, program: { ...summary.program!, status: "paused" } }, 9).rewards[0].available).toBe(false);
  });
});

describe("ActivityList", () => {
  const op = (o: Partial<Operation>): Operation => ({
    at: "2026-11-28T10:15:00Z",
    type: "earn",
    delta: 1,
    customer: "Maria I.",
    employee: "Ana",
    reward: null,
    reversed: false,
    without_qr: false,
    ...o,
  });
  const html = (operations: Operation[] | null) =>
    renderToStaticMarkup(createElement(ActivityList, { operations, now: new Date("2026-11-28T12:00:00Z") }));

  it("shows empty and error states", () => {
    expect(html([])).toContain("Nicio operație încă");
    expect(html(null)).toContain("nu s-a putut încărca");
  });

  it("groups by day and marks reversed and without-QR operations", () => {
    const out = html([
      op({ without_qr: true }),
      op({ type: "redemption", delta: -5, reward: "Cannolo", reversed: true }),
      op({ at: "2026-11-27T09:00:00Z", type: "reversal", delta: -1 }),
    ]);
    expect(out).toContain("Azi");
    expect(out).toContain("Ieri");
    expect(out).toContain("Fără QR");
    expect(out).toContain("Anulată");
    expect(out).toContain("Recompensă: Cannolo");
    expect(out).toContain("12:15"); // Bucharest time
  });

  it("names a correction that changed no balance instead of showing −0", () => {
    const out = html([op({ type: "reversal", delta: 0 }), op({ type: "reversal", delta: -1 })]);
    expect(out).toContain("Corecție fără efect asupra soldului");
    expect(out).toContain("Corecție −1");
    expect(out).not.toContain("−0");
  });
});
