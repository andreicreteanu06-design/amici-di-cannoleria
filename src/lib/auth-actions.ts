"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const LoginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

export type LoginState = { error: string } | undefined;

// One message for bad input and bad credentials, so the form does not reveal which accounts exist.
const INVALID = "Email sau parolă greșită.";

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = LoginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: INVALID };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: INVALID };

  const employee = await getCurrentEmployee(supabase);
  if (!employee) {
    await supabase.auth.signOut();
    return { error: "Contul nu are acces la aplicație." };
  }
  redirect(employee.role === "admin" ? "/admin" : "/staff");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
