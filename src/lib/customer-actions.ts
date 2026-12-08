"use server";

import { redirect } from "next/navigation";
import { getCurrentCustomer } from "@/lib/customer";
import { CONSENT_VERSIONS, parseRegistration } from "@/lib/registration";
import { createClient } from "@/lib/supabase/server";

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
 * Runs after the browser verified the SMS code (lib/phone-otp.ts): registers the customer
 * (mode=register) or opens the card (mode=login), then redirects. Identity comes only from the
 * session cookie that verification set, and register_customer reads the verified phone from
 * auth.users; every form field is validated again here. Returns a message only on failure.
 */
export async function finishPhoneSignIn(data: FormData): Promise<{ form: string }> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return { form: "Sesiunea a expirat. Cere un cod nou." };

  if (field(data, "mode") === "register") {
    const parsed = parseRegistration(data);
    if (!parsed.ok) return { form: "Verifică datele din formular și încearcă din nou." };
    const registration = parsed.data;
    const { data: registered, error } = await supabase.rpc("register_customer", {
      p_full_name: registration.fullName,
      p_email: registration.email,
      p_accept_terms: true,
      p_terms_version: CONSENT_VERSIONS.program_terms,
      p_privacy_version: CONSENT_VERSIONS.privacy_notice,
      p_marketing: registration.marketing,
      p_marketing_version: CONSENT_VERSIONS.marketing,
    });
    if (error) return { form: REGISTER_ERRORS[error.message] ?? "Înscrierea nu a reușit. Încearcă din nou." };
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
