"use server";

import { redirect } from "next/navigation";
import { getCurrentCustomer } from "@/lib/customer";
import { CONSENT_VERSIONS, normalizePhone, parseRegistration, type RegistrationErrors } from "@/lib/registration";
import { createClient } from "@/lib/supabase/server";

export type PhoneFlowValues = { full_name?: string; phone?: string; email?: string; marketing?: boolean; terms?: boolean };
export type PhoneFlowState = {
  step: "details" | "code";
  mode: "register" | "login";
  values: PhoneFlowValues;
  errors: RegistrationErrors & { code?: string; form?: string };
  notice?: string;
};

// Same text whether or not the phone already has an account (no enumeration).
const CODE_SENT = "Dacă numărul este corect, vei primi în scurt timp un SMS cu un cod de verificare.";

const REGISTER_ERRORS: Record<string, string> = {
  consent_version_mismatch: "Textele programului au fost actualizate. Reîncarcă pagina și încearcă din nou.",
  customer_not_active: "Contul tău nu este activ. Te rugăm să vorbești cu personalul Cannoleria.",
  card_not_active: "Contul tău nu este activ. Te rugăm să vorbești cu personalul Cannoleria.",
  phone_conflict: "Numărul este legat de alt cont. Te rugăm să vorbești cu personalul Cannoleria.",
  not_allowed: "Acest număr nu poate fi folosit pentru un card de client.",
  phone_not_verified: "Numărul nu a fost verificat. Cere un cod nou.",
};

const field = (data: FormData, key: string) => {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
};

/**
 * One action for both steps of the phone flow (registration and sign-in):
 * intent=send sends the SMS code, intent=verify checks it and finishes.
 * Everything is validated again on every step; identity comes only from Supabase.
 */
export async function phoneStep(_prev: PhoneFlowState, data: FormData): Promise<PhoneFlowState> {
  const mode = field(data, "mode") === "login" ? "login" : "register";
  const verifying = field(data, "intent") === "verify";
  const values: PhoneFlowValues = {
    full_name: field(data, "full_name"),
    phone: field(data, "phone"),
    email: field(data, "email"),
    marketing: field(data, "marketing") === "on",
    terms: field(data, "terms") === "on",
  };
  const back = (errors: PhoneFlowState["errors"]): PhoneFlowState => ({ step: "details", mode, values, errors });

  let phone: string;
  let registration = null;
  if (mode === "register") {
    const parsed = parseRegistration(data);
    if (!parsed.ok) return back(parsed.errors);
    registration = parsed.data;
    phone = parsed.data.phone;
  } else {
    const normalized = normalizePhone(values.phone ?? "");
    if (!normalized) return back({ phone: "Introdu un număr de mobil valid, de exemplu 0722 123 456." });
    phone = normalized;
  }
  const codeStep = (extra: Partial<PhoneFlowState> = {}): PhoneFlowState => ({
    step: "code",
    mode,
    values: { ...values, phone },
    errors: {},
    ...extra,
  });

  const supabase = await createClient();

  if (!verifying) {
    // shouldCreateUser: true for sign-in too, so the response never reveals whether the phone is registered.
    // captchaToken: filled by a Turnstile or hCaptcha widget once CAPTCHA is enabled in Supabase (docs/CUSTOMER.md);
    // Supabase checks it with the secret stored in the dashboard, never in this app.
    const captchaToken = field(data, "cf-turnstile-response") || field(data, "h-captcha-response") || undefined;
    const { error } = await supabase.auth.signInWithOtp({ phone, options: { shouldCreateUser: true, captchaToken } });
    if (error) {
      return back({
        form:
          error.status === 429
            ? "Prea multe încercări. Așteaptă un minut și încearcă din nou."
            : "Nu am putut trimite codul acum. Încearcă din nou în câteva minute.",
      });
    }
    return codeStep({ notice: CODE_SENT });
  }

  const code = field(data, "code").replace(/\s/g, "");
  if (!/^\d{4,10}$/.test(code)) return codeStep({ errors: { code: "Codul are doar cifre. Verifică SMS-ul primit." } });

  const { error: verifyError } = await supabase.auth.verifyOtp({ phone, token: code, type: "sms" });
  if (verifyError) return codeStep({ errors: { code: "Codul nu este corect sau a expirat." } });

  if (registration) {
    const { data: registered, error } = await supabase.rpc("register_customer", {
      p_full_name: registration.fullName,
      p_email: registration.email,
      p_accept_terms: true,
      p_terms_version: CONSENT_VERSIONS.program_terms,
      p_privacy_version: CONSENT_VERSIONS.privacy_notice,
      p_marketing: registration.marketing,
      p_marketing_version: CONSENT_VERSIONS.marketing,
    });
    if (error) return back({ form: REGISTER_ERRORS[error.message] ?? "Înscrierea nu a reușit. Încearcă din nou." });
    redirect(registration.email && registered?.email_saved === false ? "/inscriere/gata?email=0" : "/inscriere/gata");
  }

  const customer = await getCurrentCustomer(supabase);
  redirect(customer ? "/card" : "/inscriere?neinscris=1");
}

/** Grants or withdraws marketing consent for the signed-in customer. */
export async function updateMarketingConsent(data: FormData) {
  const supabase = await createClient();
  if (!(await getCurrentCustomer(supabase))) redirect("/card/intrare");
  const { error } = await supabase.rpc("set_marketing_consent", {
    p_granted: field(data, "marketing") === "on",
    p_text_version: CONSENT_VERSIONS.marketing,
  });
  redirect(error ? "/card/profil?eroare=1" : "/card/profil");
}

export async function signOutCustomer() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/card/intrare");
}
