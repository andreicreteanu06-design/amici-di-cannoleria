/**
 * MOCKED tests. Supabase Auth (phone OTP) and the database are replaced by an
 * in-memory fake. They check our decisions: what is validated, what is sent to
 * Supabase, what is never taken from the browser, and where users are redirected.
 * The code is sent and verified in the browser (lib/phone-otp.ts); the server only
 * finishes registration or sign-in (finishPhoneSignIn).
 * Real OTP delivery is covered only by tests/integration (needs an SMS provider
 * or Supabase test phone numbers).
 */
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));

import { createServerClient } from "@supabase/ssr";
import { ProfileView } from "@/components/customer-profile";
import { SuspendedView } from "@/components/customer-suspended";
import { requireCustomer, requireSuspendedCustomer } from "@/lib/customer";
import {
  finishPhoneSignIn,
  rotateMyQrCode,
  signOutCustomer,
  updateMarketingConsent,
  withdrawMyMarketingConsent,
} from "@/lib/customer-actions";
import { BAD_CODE, cleanCode, SEND_FAILED, sendCode, VERIFY_FAILED, verifyCode } from "@/lib/phone-otp";
import { CONSENT_VERSIONS } from "@/lib/registration";
import { createClient } from "@/lib/supabase/server";
import { proxy } from "@/proxy";

type Fake = ReturnType<typeof fakeSupabase>;

function fakeSupabase(
  opts: {
    sub?: string;
    customer?: Record<string, unknown> | null;
    otpError?: { message: string; status?: number };
    verifyError?: boolean;
    rpcError?: string;
    rpcErrorOn?: string;
    rpcData?: unknown;
    /** Per-function results; wins over rpcData for the functions it names (null included). */
    rpcByName?: Record<string, unknown>;
  } = {},
) {
  const calls = {
    otp: [] as unknown[],
    verify: [] as unknown[],
    rpc: [] as [string, Record<string, unknown>][],
    filters: [] as [string, unknown][],
    signOut: 0,
  };
  const query = {
    select: () => query,
    eq: (column: string, value: unknown) => {
      calls.filters.push([column, value]);
      return query;
    },
    maybeSingle: async () => ({ data: opts.customer ?? null, error: null }),
  };
  const client = {
    calls,
    auth: {
      getClaims: async () => (opts.sub ? { data: { claims: { sub: opts.sub } }, error: null } : { data: null, error: null }),
      signInWithOtp: async (args: unknown) => {
        calls.otp.push(args);
        return { data: {}, error: opts.otpError ?? null };
      },
      verifyOtp: async (args: unknown) => {
        calls.verify.push(args);
        return opts.verifyError
          ? { data: { session: null, user: null }, error: { message: "Token has expired or is invalid" } }
          : { data: { session: {}, user: { id: opts.sub ?? "user-1" } }, error: null };
      },
      signOut: async () => {
        calls.signOut += 1;
        return { error: null };
      },
    },
    from: () => query,
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.rpc.push([name, args]);
      if (opts.rpcError && (!opts.rpcErrorOn || opts.rpcErrorOn === name)) return { data: null, error: { message: opts.rpcError } };
      if (opts.rpcByName && name in opts.rpcByName) return { data: opts.rpcByName[name], error: null };
      return { data: opts.rpcData ?? { marketing: true }, error: null };
    },
  };
  vi.mocked(createClient).mockResolvedValue(client as never);
  vi.mocked(createServerClient).mockReturnValue(client as never);
  return client;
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

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const registration = { mode: "register", full_name: "Maria Ionescu", phone: "+40722123456", terms: "on" };

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("sending the code from the browser [mocked]", () => {
  it("asks Supabase for a code with shouldCreateUser, so registered and new phones get the same answer", async () => {
    const client = fakeSupabase();
    expect(await sendCode(client.auth as never, "+40722123456")).toEqual({ ok: true });
    expect(client.calls.otp).toEqual([{ phone: "+40722123456", options: { shouldCreateUser: true, captchaToken: undefined } }]);
  });

  it("passes a CAPTCHA token through to Supabase when a widget provides one", async () => {
    const client = fakeSupabase();
    await sendCode(client.auth as never, "+40722123456", "turnstile-token");
    expect(client.calls.otp).toEqual([{ phone: "+40722123456", options: { shouldCreateUser: true, captchaToken: "turnstile-token" } }]);
  });

  it("reports a provider failure without saying anything about the account", async () => {
    const client = fakeSupabase({ otpError: { message: "Phone provider unavailable", status: 500 } });
    expect(await sendCode(client.auth as never, "+40722123456")).toEqual({ ok: false, message: SEND_FAILED });
  });

  it("asks the customer to wait when Supabase rate-limits", async () => {
    const client = fakeSupabase({ otpError: { message: "rate limit", status: 429 } });
    expect(await sendCode(client.auth as never, "+40722123456")).toMatchObject({ ok: false, message: expect.stringContaining("Așteaptă") });
  });
});

describe("verifying the code from the browser [mocked]", () => {
  it("accepts 4-10 digits with spaces and rejects anything else before calling Supabase", () => {
    expect(cleanCode(" 123 456 ")).toBe("123456");
    for (const bad of ["12ab", "123", "12345678901", ""]) expect(cleanCode(bad)).toBeNull();
    expect(BAD_CODE).toContain("cifre");
  });

  it("checks the code as an SMS code for that phone", async () => {
    const client = fakeSupabase();
    expect(await verifyCode(client.auth as never, "+40722123456", "123456")).toEqual({ ok: true });
    expect(client.calls.verify).toEqual([{ phone: "+40722123456", token: "123456", type: "sms" }]);
  });

  it("says only that the code is wrong or expired", async () => {
    const client = fakeSupabase({ verifyError: true });
    expect(await verifyCode(client.auth as never, "+40722123456", "000000")).toEqual({ ok: false, message: VERIFY_FAILED });
  });
});

describe("finishing on the server after the code is verified [mocked]", () => {
  it("does nothing without the session the verification sets", async () => {
    const client = fakeSupabase();
    expect(await finishPhoneSignIn(form(registration))).toEqual({ form: "Sesiunea a expirat. Cere un cod nou." });
    expect(client.calls.rpc).toEqual([]);
  });

  it("validates the form again on the server and registers nothing when it is invalid", async () => {
    const client = fakeSupabase({ sub: "user-1" });
    expect(await finishPhoneSignIn(form({ ...registration, terms: "" }))).toHaveProperty("form");
    expect(await finishPhoneSignIn(form({ ...registration, full_name: "" }))).toHaveProperty("form");
    expect(client.calls.rpc).toEqual([]);
  });

  it("registers with server-side consent versions and never with values sent by the browser", async () => {
    const client = fakeSupabase({ sub: "user-1" });
    const target = await redirectedTo(() =>
      finishPhoneSignIn(form({ ...registration, terms_version: "v999", marketing_version: "v999", customer_id: "someone-else", role: "admin" })),
    );
    expect(target).toBe("/inscriere/gata");
    expect(client.calls.otp).toEqual([]);
    expect(client.calls.verify).toEqual([]);
    expect(client.calls.rpc).toEqual([
      [
        "register_customer",
        {
          p_full_name: "Maria Ionescu",
          p_email: null,
          p_accept_terms: true,
          p_terms_version: CONSENT_VERSIONS.program_terms,
          p_privacy_version: CONSENT_VERSIONS.privacy_notice,
          p_marketing: false,
          p_marketing_version: CONSENT_VERSIONS.marketing,
        },
      ],
    ]);
  });

  it("passes marketing consent only when the box was ticked", async () => {
    const client = fakeSupabase({ sub: "user-1" });
    await redirectedTo(() => finishPhoneSignIn(form({ ...registration, marketing: "on" })));
    expect(client.calls.rpc[0][1].p_marketing).toBe(true);
  });

  it("explains database refusals in Romanian", async () => {
    fakeSupabase({ sub: "user-1", rpcError: "consent_version_mismatch" });
    expect(await finishPhoneSignIn(form(registration))).toEqual({
      form: "Textele programului au fost actualizate. Reîncarcă pagina și încearcă din nou.",
    });
  });

  it("finishes registration when the email could not be saved, without saying whose it is", async () => {
    fakeSupabase({ sub: "user-1", rpcData: { customer_id: "c1", card_id: "k1", created: true, email_saved: false } });
    expect(await redirectedTo(() => finishPhoneSignIn(form({ ...registration, email: "a@b.ro" })))).toBe("/inscriere/gata?email=0");
    fakeSupabase({ sub: "user-1", rpcData: { customer_id: "c1", card_id: "k1", created: true, email_saved: true } });
    expect(await redirectedTo(() => finishPhoneSignIn(form({ ...registration, email: "a@b.ro" })))).toBe("/inscriere/gata");
  });

  it("sends a returning customer to their card after sign-in", async () => {
    fakeSupabase({ sub: "user-1", customer: { id: "c1", full_name: "Maria" } });
    expect(await redirectedTo(() => finishPhoneSignIn(form({ mode: "login", phone: "+40722123456" })))).toBe("/card");
  });

  it("sends a verified phone without a card to registration", async () => {
    fakeSupabase({ sub: "user-1", customer: null });
    expect(await redirectedTo(() => finishPhoneSignIn(form({ mode: "login", phone: "+40722123456" })))).toBe("/inscriere?neinscris=1");
  });
});

describe("requireCustomer (customer page guard) [mocked]", () => {
  it("sends visitors without a session to the sign-in page", async () => {
    fakeSupabase();
    expect(await redirectedTo(() => requireCustomer())).toBe("/card/intrare");
  });

  it("sends signed-in users without an active customer profile to registration", async () => {
    fakeSupabase({ sub: "user-1", customer: null });
    expect(await redirectedTo(() => requireCustomer())).toBe("/inscriere?neinscris=1");
  });

  it("looks the customer up by the verified session user only", async () => {
    const client: Fake = fakeSupabase({
      sub: "user-1",
      customer: { id: "c1", full_name: "Maria", phone_e164: "+40722123456", email: null, created_at: "2026-11-27" },
    });
    await expect(requireCustomer()).resolves.toMatchObject({ id: "c1", fullName: "Maria" });
    expect(client.calls.filters).toEqual([
      ["auth_user_id", "user-1"],
      ["status", "active"],
    ]);
  });
});

describe("marketing consent from the profile page [mocked]", () => {
  it("records the choice with the server's text version", async () => {
    const client = fakeSupabase({ sub: "user-1", customer: { id: "c1", full_name: "Maria" } });
    expect(await redirectedTo(() => updateMarketingConsent(form({ marketing: "off", marketing_version: "v999" })))).toBe("/card/profil");
    expect(client.calls.rpc).toEqual([["set_marketing_consent", { p_granted: false, p_text_version: CONSENT_VERSIONS.marketing }]]);
  });

  it("grants as before when an active customer ticks it", async () => {
    const client = fakeSupabase({ sub: "user-1", customer: { id: "c1", full_name: "Maria" } });
    expect(await redirectedTo(() => updateMarketingConsent(form({ marketing: "on" })))).toBe("/card/profil");
    expect(client.calls.rpc).toEqual([["set_marketing_consent", { p_granted: true, p_text_version: CONSENT_VERSIONS.marketing }]]);
  });

  it("requires a signed-in customer", async () => {
    const client = fakeSupabase();
    expect(await redirectedTo(() => updateMarketingConsent(form({ marketing: "on" })))).toBe("/card/intrare");
    expect(client.calls.rpc).toEqual([]);
  });

  it("shows a withdrawal made from the suspended-card page in the history under a plain label", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileView, {
        customer: { id: "c1", fullName: "Maria", phone: "+40722123456", email: null, createdAt: "2026-11-27T10:00:00Z" },
        consents: [
          { purpose: "marketing", text_version: "v1", status: "revoked", collection_method: "customer_self_service", created_at: "2026-12-11T10:00:00Z" },
        ],
        error: false,
      }),
    );
    expect(html).toContain("prin contul tău");
    expect(html).not.toContain("customer_self_service");
    expect(html).toContain("Vreau să primesc oferte și noutăți"); // an active customer can grant again from the profile
  });
});

describe("proxy for customer pages [mocked]", () => {
  const request = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));

  it("redirects visitors without a session from customer pages to sign-in", async () => {
    fakeSupabase();
    for (const path of ["/card", "/card/profil", "/card/suspendat", "/inscriere/gata"]) {
      const response = await proxy(request(path));
      expect(new URL(response.headers.get("location") ?? "http://x/none").pathname, path).toBe("/card/intrare");
    }
  });

  it("treats an expired or forged session cookie like no session", async () => {
    fakeSupabase(); // getClaims finds no valid claims for the cookie
    const expired = new NextRequest(new URL("/card", "http://localhost:3000"), { headers: { cookie: "sb-example-auth-token=expired" } });
    expect(new URL((await proxy(expired)).headers.get("location") ?? "http://x/none").pathname).toBe("/card/intrare");
  });

  it("leaves registration, sign-in and legal pages public", async () => {
    fakeSupabase();
    for (const path of ["/inscriere", "/card/intrare", "/termeni", "/confidentialitate"]) {
      expect((await proxy(request(path))).headers.get("location"), path).toBeNull();
    }
  });
});

describe("customer sign-out [mocked]", () => {
  it("ends the Supabase session and returns to the sign-in page", async () => {
    const client = fakeSupabase({ sub: "user-1", customer: { id: "c1", full_name: "Maria" } });
    expect(await redirectedTo(() => signOutCustomer())).toBe("/card/intrare");
    expect(client.calls.signOut).toBe(1);
  });
});

describe("QR code rotation by the customer [mocked]", () => {
  it("needs a signed-in customer and calls nothing otherwise", async () => {
    const client = fakeSupabase();
    expect(await redirectedTo(() => rotateMyQrCode())).toBe("/card/intrare");
    expect(client.calls.rpc).toEqual([]);
  });

  it("rotates the card from the customer's own session, never an id sent by the browser", async () => {
    const client = fakeSupabase({ sub: "user-1", customer: { id: "c1", full_name: "Maria" }, rpcData: { card: { id: "own-card" } } });
    expect(await rotateMyQrCode()).toMatchObject({ ok: true });
    expect(client.calls.rpc).toEqual([
      ["get_my_card", undefined],
      ["rotate_card_qr_token", { p_card_id: "own-card" }],
    ]);
  });

  it("asks the customer to wait after a recent change", async () => {
    fakeSupabase({ sub: "user-1", customer: { id: "c1", full_name: "Maria" }, rpcData: { card: { id: "own-card" } }, rpcError: "rotation_too_soon", rpcErrorOn: "rotate_card_qr_token" });
    expect(await rotateMyQrCode()).toMatchObject({ ok: false, message: expect.stringContaining("minut") });
  });
});

describe("blocked customer [mocked]", () => {
  it("sends a blocked customer to a clear message instead of the registration form", async () => {
    fakeSupabase({ sub: "user-1", customer: null, rpcData: "blocked" });
    expect(await redirectedTo(() => requireCustomer())).toBe("/card/suspendat");
  });

  it("keeps a blocked customer out of the card actions: no QR change, no consent change from the profile", async () => {
    // getCurrentCustomer finds only active customers, so a blocked one has none
    const client = fakeSupabase({ sub: "user-1", customer: null });
    expect(await redirectedTo(() => rotateMyQrCode())).toBe("/card/intrare");
    expect(await redirectedTo(() => updateMarketingConsent(form({ marketing: "on" })))).toBe("/card/intrare");
    expect(client.calls.rpc).toEqual([]);
  });
});

/** What Next.js passes to a form action: the submitted fields. withdrawMyMarketingConsent declares none. */
const submitWithdrawal = withdrawMyMarketingConsent as unknown as (data: FormData) => Promise<void>;

describe("withdrawing marketing consent from the suspended-card page [mocked]", () => {
  it("calls withdraw_my_marketing_consent with no arguments and returns to the page", async () => {
    const client = fakeSupabase({ sub: "user-1" });
    expect(await redirectedTo(() => submitWithdrawal(form({})))).toBe("/card/suspendat");
    expect(client.calls.rpc).toEqual([["withdraw_my_marketing_consent", undefined]]);
  });

  it("ignores a customer id, a status or a grant slipped into the form", async () => {
    const client = fakeSupabase({ sub: "user-1" });
    const forged = form({ customer_id: "someone-else", p_customer_id: "someone-else", marketing: "on", status: "active" });
    expect(await redirectedTo(() => submitWithdrawal(forged))).toBe("/card/suspendat");
    expect(client.calls.rpc).toEqual([["withdraw_my_marketing_consent", undefined]]);
  });

  it("does not look up the customer from the app: the database decides from the session (blocked customers included)", async () => {
    const client = fakeSupabase({ sub: "user-1", customer: null });
    expect(await redirectedTo(() => submitWithdrawal(form({})))).toBe("/card/suspendat");
    expect(client.calls.filters).toEqual([]);
    expect(client.calls.rpc.map(([name]) => name)).toEqual(["withdraw_my_marketing_consent"]);
  });

  it("sends a visitor without a session to sign-in and calls nothing", async () => {
    const client = fakeSupabase();
    expect(await redirectedTo(() => submitWithdrawal(form({})))).toBe("/card/intrare");
    expect(client.calls.rpc).toEqual([]);
  });

  it("reports a refusal or failure only as a generic error flag", async () => {
    for (const refusal of ["not_a_customer", "permission denied for function withdraw_my_marketing_consent", "fetch failed"]) {
      fakeSupabase({ sub: "user-1", rpcError: refusal });
      expect(await redirectedTo(() => submitWithdrawal(form({})))).toBe("/card/suspendat?eroare=1");
    }
  });
});

describe("suspended-card page guard [mocked]", () => {
  it("sends a visitor without a session to sign-in and calls nothing", async () => {
    const client = fakeSupabase();
    expect(await redirectedTo(() => requireSuspendedCustomer())).toBe("/card/intrare");
    expect(client.calls.rpc).toEqual([]);
  });

  it("gives a blocked customer their own marketing choice, from two argument-free functions and nothing else", async () => {
    for (const marketing of [true, false]) {
      const client = fakeSupabase({ sub: "user-1", rpcByName: { my_customer_status: "blocked", my_marketing_consent: marketing } });
      expect(await requireSuspendedCustomer()).toEqual({ marketing });
      expect(client.calls.rpc).toEqual([
        ["my_customer_status", undefined],
        ["my_marketing_consent", undefined],
      ]);
      expect(client.calls.filters).toEqual([]); // no table read: no card, ledger or consent history
    }
  });

  it("sends an active customer to the card, where the profile manages the choice", async () => {
    const client = fakeSupabase({ sub: "user-1", rpcByName: { my_customer_status: "active" } });
    expect(await redirectedTo(() => requireSuspendedCustomer())).toBe("/card");
    expect(client.calls.rpc.map(([name]) => name)).toEqual(["my_customer_status"]);
  });

  it("sends anyone without a blocked profile (no profile, staff, owner, anonymized) away before reading any consent", async () => {
    for (const status of [null, "anonymized"]) {
      const client = fakeSupabase({ sub: "user-1", rpcByName: { my_customer_status: status } });
      expect(await redirectedTo(() => requireSuspendedCustomer()), String(status)).toBe("/inscriere?neinscris=1");
      expect(client.calls.rpc.map(([name]) => name)).toEqual(["my_customer_status"]);
    }
  });

  it("treats an unknown choice (null or an error) as unknown, never as granted or withdrawn", async () => {
    fakeSupabase({ sub: "user-1", rpcByName: { my_customer_status: "blocked", my_marketing_consent: null } });
    expect(await requireSuspendedCustomer()).toEqual({ marketing: null });
    fakeSupabase({ sub: "user-1", rpcByName: { my_customer_status: "blocked" }, rpcError: "fetch failed", rpcErrorOn: "my_marketing_consent" });
    expect(await requireSuspendedCustomer()).toEqual({ marketing: null });
  });
});

describe("suspended-card page [mocked]", () => {
  const render = (marketing: boolean | null, error = false) => renderToStaticMarkup(createElement(SuspendedView, { marketing, error }));
  const WITHDRAW = "Nu mai vreau oferte și noutăți";

  it("says the card is suspended and that stamps and rewards cannot be used for now", () => {
    const html = render(true);
    expect(html).toContain("Cardul tău este suspendat");
    expect(html).toContain("nu poți folosi ștampilele și recompensele");
  });

  it("offers only the withdrawal when marketing is granted", () => {
    const html = render(true);
    expect(html).toContain(WITHDRAW);
    expect(html).toContain("Primești oferte și noutăți");
    expect(html).not.toContain("Vreau să primesc");
  });

  it("says no offers are sent and shows no button when marketing is not granted", () => {
    const html = render(false);
    expect(html).toContain("Nu primești oferte și noutăți");
    expect(html).not.toContain(WITHDRAW);
    expect(html).not.toContain("Vreau să primesc");
  });

  it("claims nothing about the choice when it is unknown", () => {
    const html = render(null);
    expect(html).not.toContain(WITHDRAW);
    expect(html).not.toContain("Primești oferte");
    expect(html).not.toContain("Nu primești oferte");
    expect(html).toContain("Nu putem afișa acum");
  });

  it("shows a failed withdrawal as an alert", () => {
    expect(render(true, true)).toContain('role="alert"');
    expect(render(true, false)).not.toContain('role="alert"');
  });

  it("keeps sign-out and shows no card data, history or invented contact address", () => {
    for (const marketing of [true, false, null]) {
      const html = render(marketing);
      expect(html).toContain("Ieși din cont");
      for (const absent of ["QR", "Sold", "Istoric", "Ce ai acceptat", "DE COMPLETAT", "@", 'href="/card"']) expect(html).not.toContain(absent);
    }
  });

  it("after a withdrawal the page reloads with the new state, without signing in again", async () => {
    fakeSupabase({ sub: "user-1", rpcByName: { my_customer_status: "blocked", my_marketing_consent: true } });
    expect(render((await requireSuspendedCustomer()).marketing)).toContain(WITHDRAW);

    const client = fakeSupabase({ sub: "user-1", rpcByName: { my_customer_status: "blocked", my_marketing_consent: false } });
    expect(await redirectedTo(() => submitWithdrawal(form({})))).toBe("/card/suspendat");
    const after = render((await requireSuspendedCustomer()).marketing);
    expect(after).toContain("Nu primești oferte și noutăți");
    expect(after).not.toContain(WITHDRAW);
    expect(client.calls.rpc.map(([name]) => name)).toEqual(["withdraw_my_marketing_consent", "my_customer_status", "my_marketing_consent"]);
  });
});
