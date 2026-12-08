"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentEmployee } from "@/lib/auth";
import { RESET_SENT } from "@/lib/password-view";
import { createClient } from "@/lib/supabase/server";

/**
 * Staff password reset with Supabase's recovery email. The email's link comes from the Supabase
 * "Reset Password" template ({{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery,
 * docs/AUTH.md); the token is checked on the server in app/auth/confirm/route.ts.
 */
export async function requestPasswordReset(_prev: { message: string } | null, form: FormData): Promise<{ message: string }> {
  const email = z.email().max(254).safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (email.success) {
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(email.data); // errors are not shown: same answer for every address
  }
  return { message: RESET_SENT };
}

const NewPassword = z
  .object({ password: z.string().min(10).max(72), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"] });

/** Sets the new password for the session opened by the recovery link, then continues as that employee. */
export async function setNewPassword(_prev: { error: string } | null, form: FormData): Promise<{ error: string }> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login?eroare=link");

  const parsed = NewPassword.safeParse({ password: form.get("password"), confirm: form.get("confirm") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.path[0] === "confirm" ? "Parolele nu sunt identice." : "Parola trebuie să aibă între 10 și 72 de caractere." };
  }
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const code = (error as { code?: string }).code;
    return {
      error:
        code === "weak_password"
          ? "Parola e prea simplă. Alege una mai lungă, greu de ghicit."
          : code === "same_password"
            ? "Alege o parolă diferită de cea veche."
            : "Parola nu a putut fi schimbată. Cere un link nou.",
    };
  }
  const employee = await getCurrentEmployee(supabase);
  if (!employee) {
    await supabase.auth.signOut();
    redirect("/login");
  }
  redirect(employee.role === "admin" ? "/admin" : "/staff");
}
