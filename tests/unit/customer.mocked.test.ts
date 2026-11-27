/**
 * MOCKED tests. Supabase Auth (phone OTP) and the database are replaced by an
 * in-memory fake. They check our decisions: what is validated, what is sent to
 * Supabase, what is never taken from the browser, and where users are redirected.
 * Real OTP delivery is covered only by tests/integration (needs an SMS provider
 * or Supabase test phone numbers).
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));

import { createServerClient } from "@supabase/ssr";
import { requireCustomer } from "@/lib/customer";
import { phoneStep, updateMarketingConsent, type PhoneFlowState } from "@/lib/customer-actions";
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
    rpcData?: Record<string, unknown>;
  } = {},
) {
  const calls = {
    otp: [] as unknown[],
    verify: [] as unknown[],
    rpc: [] as [string, Record<string, unknown>][],
    filters: [] as [string, unknown][],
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
      signOut: async () => ({ error: null }),
    },
    from: () => query,
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.rpc.push([name, args]);
      return opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: opts.rpcData ?? { marketing: true }, error: null };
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

const initial = (mode: "register" | "login"): PhoneFlowState => ({ step: "details", mode, values: {}, errors: {} });
const registration = { intent: "send", mode: "register", full_name: "Maria Ionescu", phone: "0722 123 456", terms: "on" };

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("sending the verification code [mocked]", () => {
  it("does not contact Supabase when the form is invalid", async () => {
    const client = fakeSupabase();
    const state = await phoneStep(initial("register"), form({ ...registration, phone: "123", terms: "" }));
    expect(state.step).toBe("details");
    expect(state.errors).toMatchObject({ phone: expect.any(String), terms: expect.any(String) });
    expect(client.calls.otp).toEqual([]);
  });

  it("sends the code to the normalized phone and moves to the code step", async () => {
    const client = fakeSupabase();
    const state = await phoneStep(initial("register"), form(registration));
    expect(client.calls.otp).toEqual([{ phone: "+40722123456", options: { shouldCreateUser: true } }]);
    expect(state).toMatchObject({ step: "code", values: { phone: "+40722123456", full_name: "Maria Ionescu" } });
  });

  it("answers sign-in requests the same way whether or not the phone is registered", async () => {
    const client = fakeSupabase();
    const state = await phoneStep(initial("login"), form({ intent: "send", mode: "login", phone: "0722123456" }));
    expect(client.calls.otp).toEqual([{ phone: "+40722123456", options: { shouldCreateUser: true } }]);
    const register = await phoneStep(initial("register"), form(registration));
    expect(state.notice).toBe(register.notice);
  });

  it("reports a provider failure without saying anything about the account", async () => {
    fakeSupabase({ otpError: { message: "Unsupported phone provider", status: 400 } });
    const state = await phoneStep(initial("register"), form(registration));
    expect(state.step).toBe("details");
    expect(state.errors.form).toBe("Nu am putut trimite codul acum. Încearcă din nou în câteva minute.");
  });

  it("passes a CAPTCHA token from a Turnstile or hCaptcha widget to Supabase, and nothing when there is none", async () => {
    const client = fakeSupabase();
    await phoneStep(initial("register"), form({ ...registration, "cf-turnstile-response": "turnstile-token" }));
    await phoneStep(initial("login"), form({ intent: "send", mode: "login", phone: "0722123456", "h-captcha-response": "hcaptcha-token" }));
    await phoneStep(initial("register"), form(registration));
    expect(client.calls.otp.map((c) => (c as { options: { captchaToken?: string } }).options.captchaToken)).toEqual([
      "turnstile-token",
      "hcaptcha-token",
      undefined,
    ]);
  });

  it("asks the customer to wait when Supabase rate-limits", async () => {
    fakeSupabase({ otpError: { message: "For security purposes...", status: 429 } });
    const state = await phoneStep(initial("register"), form(registration));
    expect(state.errors.form).toBe("Prea multe încercări. Așteaptă un minut și încearcă din nou.");
  });
});

describe("verifying the code [mocked]", () => {
  const verify = { ...registration, intent: "verify", phone: "+40722123456", code: "123456" };

  it("keeps the customer on the code step when the code is wrong, and registers nothing", async () => {
    const client = fakeSupabase({ verifyError: true });
    const state = await phoneStep(initial("register"), form(verify));
    expect(state).toMatchObject({ step: "code", errors: { code: "Codul nu este corect sau a expirat." } });
    expect(client.calls.rpc).toEqual([]);
  });

  it("rejects a malformed code without calling Supabase", async () => {
    const client = fakeSupabase();
    const state = await phoneStep(initial("register"), form({ ...verify, code: "12ab" }));
    expect(state.errors.code).toBeDefined();
    expect(client.calls.verify).toEqual([]);
  });

  it("registers with server-side consent versions and never with values sent by the browser", async () => {
    const client = fakeSupabase({ sub: "user-1" });
    const target = await redirectedTo(() =>
      phoneStep(
        initial("register"),
        form({ ...verify, terms_version: "v999", marketing_version: "v999", customer_id: "someone-else", role: "admin" }),
      ),
    );
    expect(target).toBe("/inscriere/gata");
    expect(client.calls.verify).toEqual([{ phone: "+40722123456", token: "123456", type: "sms" }]);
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
    await redirectedTo(() => phoneStep(initial("register"), form({ ...verify, marketing: "on" })));
    expect(client.calls.rpc[0][1].p_marketing).toBe(true);
  });

  it("explains database refusals in Romanian", async () => {
    fakeSupabase({ sub: "user-1", rpcError: "consent_version_mismatch" });
    const state = await phoneStep(initial("register"), form(verify));
    expect(state.errors.form).toBe("Textele programului au fost actualizate. Reîncarcă pagina și încearcă din nou.");
  });

  it("finishes registration when the email could not be saved, without saying whose it is", async () => {
    fakeSupabase({ sub: "user-1", rpcData: { customer_id: "c1", card_id: "k1", created: true, email_saved: false } });
    expect(await redirectedTo(() => phoneStep(initial("register"), form({ ...verify, email: "a@b.ro" })))).toBe("/inscriere/gata?email=0");
    fakeSupabase({ sub: "user-1", rpcData: { customer_id: "c1", card_id: "k1", created: true, email_saved: true } });
    expect(await redirectedTo(() => phoneStep(initial("register"), form({ ...verify, email: "a@b.ro" })))).toBe("/inscriere/gata");
  });

  it("sends a returning customer to their card after sign-in", async () => {
    fakeSupabase({ sub: "user-1", customer: { id: "c1", full_name: "Maria" } });
    const target = await redirectedTo(() =>
      phoneStep(initial("login"), form({ intent: "verify", mode: "login", phone: "+40722123456", code: "123456" })),
    );
    expect(target).toBe("/card");
  });

  it("sends a verified phone without a card to registration", async () => {
    fakeSupabase({ sub: "user-1", customer: null });
    const target = await redirectedTo(() =>
      phoneStep(initial("login"), form({ intent: "verify", mode: "login", phone: "+40722123456", code: "123456" })),
    );
    expect(target).toBe("/inscriere?neinscris=1");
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

  it("requires a signed-in customer", async () => {
    const client = fakeSupabase();
    expect(await redirectedTo(() => updateMarketingConsent(form({ marketing: "on" })))).toBe("/card/intrare");
    expect(client.calls.rpc).toEqual([]);
  });
});

describe("proxy for customer pages [mocked]", () => {
  const request = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));

  it("redirects visitors without a session from customer pages to sign-in", async () => {
    fakeSupabase();
    for (const path of ["/card", "/card/profil", "/inscriere/gata"]) {
      const response = await proxy(request(path));
      expect(new URL(response.headers.get("location") ?? "http://x/none").pathname, path).toBe("/card/intrare");
    }
  });

  it("leaves registration, sign-in and legal pages public", async () => {
    fakeSupabase();
    for (const path of ["/inscriere", "/card/intrare", "/termeni", "/confidentialitate"]) {
      expect((await proxy(request(path))).headers.get("location"), path).toBeNull();
    }
  });
});
