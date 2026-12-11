"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { hasRecoveryAccess, isActiveEmployeeAccount } from "@/lib/auth";
import { RECOVERY_TOKEN, RESET_SENT } from "@/lib/password-view";
import { clearRecoveryCookie, setRecoveryCookie } from "@/lib/recovery-proof";
import { createClient } from "@/lib/supabase/server";

/**
 * Staff password reset with Supabase's recovery email (docs/AUTH.md). The email's link comes from the
 * Supabase "Reset Password" template ({{ .SiteURL }}/auth/confirm#token_hash={{ .TokenHash }}&type=recovery):
 * the token travels in the fragment and is verified only by confirmRecovery, when the user presses Continue.
 */
export async function requestPasswordReset(_prev: { message: string } | null, form: FormData): Promise<{ message: string }> {
  const email = z.email().max(254).safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (email.success) {
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(email.data); // errors are not shown: same answer for every address
  }
  return { message: RESET_SENT };
}

const LINK_ERROR = "/login?eroare=link";

/**
 * The Continue button of /auth/confirm (a POST; opening the link verifies nothing, so a mail scanner that
 * opens it uses nothing up). Supabase verifies the token (single use, expiry, rate limits) and sets its
 * session cookies; then the app's signed proof is set for that user and that session. Only an active
 * employee gets the proof: any other account that verified a token is signed out again.
 */
export async function confirmRecovery(form: FormData): Promise<void> {
  const token = String(form.get("token_hash") ?? "");
  if (form.get("type") !== "recovery" || !RECOVERY_TOKEN.test(token)) redirect(LINK_ERROR);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: token });
  if (error || !data.session) redirect(LINK_ERROR);

  const { data: verified } = await supabase.auth.getClaims(data.session.access_token);
  const sub = verified?.claims?.sub;
  const sid = verified?.claims?.session_id;
  const granted =
    !!sub &&
    sub === data.user?.id &&
    typeof sid === "string" &&
    !!sid &&
    (await isActiveEmployeeAccount(supabase)) &&
    (await setRecoveryCookie({ sub, sid })); // false without RECOVERY_PROOF_SECRET: fail closed
  if (!granted) {
    await supabase.auth.signOut();
    redirect(LINK_ERROR);
  }
  redirect("/login/parola-noua");
}

const NewPassword = z
  .object({ password: z.string().min(10).max(72), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"] });

const FAILED = "Parola nu a putut fi schimbată. Cere un link nou.";
const UPDATE_ERRORS: Record<string, string> = {
  weak_password: "Parola e prea simplă. Alege una mai lungă, greu de ghicit.",
  same_password: "Alege o parolă diferită de cea veche.",
  over_request_rate_limit: "Prea multe încercări. Așteaptă câteva minute și încearcă din nou.",
};

/**
 * Sets the new password. Checks everything again itself (never trusts that the page guard ran): fresh
 * recovery session, the signed proof for this user and session, an active employee. On success the proof
 * is removed and the session ends: the employee signs in again with the new password.
 */
export async function setNewPassword(_prev: { error: string } | null, form: FormData): Promise<{ error: string }> {
  const supabase = await createClient();
  if (!(await hasRecoveryAccess(supabase))) redirect(LINK_ERROR);

  const parsed = NewPassword.safeParse({ password: form.get("password"), confirm: form.get("confirm") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.path[0] === "confirm" ? "Parolele nu sunt identice." : "Parola trebuie să aibă între 10 și 72 de caractere." };
  }

  let failure: string | null;
  try {
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    failure = error ? (UPDATE_ERRORS[(error as { code?: string }).code ?? ""] ?? FAILED) : null;
  } catch {
    failure = FAILED;
  }
  if (failure) return { error: failure };

  await clearRecoveryCookie();
  const { error: signOutError } = await supabase.auth.signOut();
  if (signOutError) {
    // Supabase could not be reached to end the session everywhere. The password is changed and Supabase has
    // already logged out the other sessions; end this one at least in this browser (local sign-out drops
    // the session cookies before it calls Supabase). Logged without any user data.
    console.error("password changed; global sign-out failed:", signOutError.name);
    await supabase.auth.signOut({ scope: "local" });
  }
  redirect("/login?parola=schimbata");
}
