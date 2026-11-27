/** Pure unit tests (no Supabase, no database): phone normalization, form validation, card progress. */
import { describe, expect, it } from "vitest";
import { describeCard } from "@/lib/card-view";
import { normalizePhone, parseRegistration } from "@/lib/registration";

describe("normalizePhone", () => {
  it.each([
    ["0722123456", "+40722123456"],
    ["0722 123 456", "+40722123456"],
    ["0722-123-456", "+40722123456"],
    ["(0722) 123.456", "+40722123456"],
    ["+40722123456", "+40722123456"],
    ["+40 722 123 456", "+40722123456"],
    ["0040722123456", "+40722123456"],
    ["40722123456", "+40722123456"],
    ["+393331234567", "+393331234567"],
    ["0049 1512 3456789", "+4915123456789"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each([
    ["", "empty"],
    ["abc", "letters"],
    ["0212345678", "Romanian landline, cannot receive SMS"],
    ["+40212345678", "Romanian landline in E.164"],
    ["072212345", "too short"],
    ["07221234567", "too long"],
    ["+4072212345", "Romanian mobile too short"],
    ["+0722123456", "country code starting with 0"],
    ["+1234567", "too short internationally"],
    ["+1234567890123456", "too long internationally"],
    ["0722123456 ext 2", "trailing text"],
  ])("rejects %s (%s)", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe("parseRegistration", () => {
  const valid = { full_name: "  Maria   Ionescu ", phone: "0722 123 456", terms: "on" };

  it("accepts the minimum: name, phone and accepted terms", () => {
    expect(parseRegistration(form(valid))).toEqual({
      ok: true,
      data: { fullName: "Maria Ionescu", phone: "+40722123456", email: null, marketing: false },
    });
  });

  it("keeps marketing off unless the box is ticked", () => {
    const result = parseRegistration(form({ ...valid, marketing: "on" }));
    expect(result.ok && result.data.marketing).toBe(true);
    const unticked = parseRegistration(form(valid));
    expect(unticked.ok && unticked.data.marketing).toBe(false);
  });

  it("stores an optional email in lower case and treats a blank one as absent", () => {
    const withEmail = parseRegistration(form({ ...valid, email: " Maria@Example.RO " }));
    expect(withEmail.ok && withEmail.data.email).toBe("maria@example.ro");
    const blank = parseRegistration(form({ ...valid, email: "   " }));
    expect(blank.ok && blank.data.email).toBeNull();
  });

  it("explains every problem in Romanian", () => {
    const result = parseRegistration(form({ full_name: "", phone: "123", email: "nu-e-email" }));
    expect(result).toEqual({
      ok: false,
      errors: {
        full_name: "Scrie-ți numele.",
        phone: "Introdu un număr de mobil valid, de exemplu 0722 123 456.",
        email: "Adresa de email nu pare corectă.",
        terms: "Pentru a te înscrie trebuie să accepți termenii programului și nota de informare.",
      },
    });
  });

  it("rejects a name longer than the database allows", () => {
    const result = parseRegistration(form({ ...valid, full_name: "a".repeat(101) }));
    expect(result.ok).toBe(false);
  });

  it("ignores fields the server decides, such as consent versions or roles", () => {
    const result = parseRegistration(form({ ...valid, terms_version: "v999", role: "admin", customer_id: "x" }));
    expect(result).toEqual({
      ok: true,
      data: { fullName: "Maria Ionescu", phone: "+40722123456", email: null, marketing: false },
    });
  });
});

describe("describeCard", () => {
  const now = new Date("2026-11-27T12:00:00Z");
  const reward = (id: string, required_stamps: number, extra: Record<string, unknown> = {}) => ({
    id,
    name: `Reward ${id}`,
    description: null,
    required_stamps,
    valid_from: null,
    valid_until: null,
    ...extra,
  });

  it("shows no progress or rewards while no program is live (draft)", () => {
    expect(describeCard({ program: null, rewards: [reward("a", 3)], balance: 0, now })).toEqual({ state: "draft" });
  });

  it("uses the configured threshold, whatever it is", () => {
    const program = { name: "P", status: "active", stamp_threshold: 8, stamp_inactivity_expiry_days: null };
    expect(describeCard({ program, rewards: [], balance: 3, now })).toMatchObject({
      state: "active",
      threshold: 8,
      progress: 3,
      remaining: 5,
      rewards: [],
    });
  });

  it("caps progress at the threshold and reports zero remaining", () => {
    const program = { name: "P", status: "active", stamp_threshold: 4, stamp_inactivity_expiry_days: null };
    expect(describeCard({ program, rewards: [], balance: 6, now })).toMatchObject({ progress: 4, remaining: 0 });
  });

  it("marks rewards available only when the balance covers them, and hides rewards outside their window", () => {
    const program = { name: "P", status: "active", stamp_threshold: 6, stamp_inactivity_expiry_days: 90 };
    const view = describeCard({
      program,
      balance: 4,
      now,
      rewards: [
        reward("cheap", 3),
        reward("dear", 6),
        reward("future", 1, { valid_from: "2026-12-01T00:00:00Z" }),
        reward("expired", 1, { valid_until: "2026-11-01T00:00:00Z" }),
      ],
    });
    expect(view).toMatchObject({ state: "active", expiryDays: 90 });
    expect(view.state === "active" && view.rewards.map((r) => [r.id, r.available])).toEqual([
      ["cheap", true],
      ["dear", false],
    ]);
  });

  it("never offers rewards as available while the program is paused", () => {
    const program = { name: "P", status: "paused", stamp_threshold: 6, stamp_inactivity_expiry_days: null };
    const view = describeCard({ program, rewards: [reward("cheap", 3)], balance: 5, now });
    expect(view.state).toBe("paused");
    expect(view.state === "paused" && view.rewards.every((r) => !r.available)).toBe(true);
  });
});
