import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The two SMS-code steps, run in the BROWSER with the publishable key. Supabase then sees each
 * visitor's own IP, so its per-IP and per-phone limits and CAPTCHA apply to every customer without
 * trusting any forwarded header (docs/SUPABASE-SETUP.md, "OTP architecture"). Registration stays on
 * the server (finishPhoneSignIn). Takes the auth client as an argument so tests use a fake.
 */
type Auth = Pick<SupabaseClient["auth"], "signInWithOtp" | "verifyOtp">;
export type OtpStep = { ok: true } | { ok: false; message: string };

// Same text whether or not the phone already has an account (no enumeration).
export const CODE_SENT = "Dacă numărul este corect, vei primi în scurt timp un SMS cu un cod de verificare.";
export const SEND_FAILED = "Nu am putut trimite codul acum. Încearcă din nou în câteva minute.";
export const VERIFY_FAILED = "Codul nu este corect sau a expirat.";
export const BAD_CODE = "Codul are doar cifre. Verifică SMS-ul primit.";

export async function sendCode(auth: Auth, phone: string, captchaToken?: string): Promise<OtpStep> {
  // shouldCreateUser: true for sign-in too, so the answer never reveals whether the phone is registered.
  // captchaToken: from a Turnstile or hCaptcha widget once CAPTCHA is on; Supabase checks it with its own secret.
  const { error } = await auth.signInWithOtp({ phone, options: { shouldCreateUser: true, captchaToken } });
  if (!error) return { ok: true };
  return { ok: false, message: error.status === 429 ? "Prea multe încercări. Așteaptă un minut și încearcă din nou." : SEND_FAILED };
}

/** Digits only, 4–10 long, spaces ignored; null when malformed (no request is made). */
export function cleanCode(input: string): string | null {
  const code = input.replace(/\s/g, "");
  return /^\d{4,10}$/.test(code) ? code : null;
}

export async function verifyCode(auth: Auth, phone: string, code: string): Promise<OtpStep> {
  const { error } = await auth.verifyOtp({ phone, token: code, type: "sms" });
  return error ? { ok: false, message: VERIFY_FAILED } : { ok: true };
}
