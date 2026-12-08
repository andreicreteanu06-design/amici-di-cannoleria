import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Link from the password-reset email. Accepts only type=recovery and always continues to the
 * new-password page: no redirect target is read from the URL (no open redirect).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const failed = NextResponse.redirect(new URL("/login?eroare=link", url));
  if (!tokenHash || url.searchParams.get("type") !== "recovery") return failed;
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
  return error ? failed : NextResponse.redirect(new URL("/login/parola-noua", url));
}
