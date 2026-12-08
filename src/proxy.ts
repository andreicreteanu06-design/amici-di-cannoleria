import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv, isSupabaseConfigured } from "@/lib/env";

const EMPLOYEE_ONLY = /^\/(staff|admin)(\/|$)/;
const CUSTOMER_ONLY = /^\/(card|card\/profil|inscriere\/gata)\/?$/;

/**
 * Refreshes the Supabase session cookie and redirects visitors without a session
 * away from staff, owner and customer pages. Optimistic only: every protected page and every
 * Server Action checks the employee or customer against the database again.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  // Not configured: protected pages fail closed when they try to create a Supabase client.
  if (!isSupabaseConfigured()) return response;

  const env = getPublicEnv();
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  const signIn = EMPLOYEE_ONLY.test(path) ? "/login" : CUSTOMER_ONLY.test(path) ? "/card/intrare" : null;
  if (!data?.claims && signIn) {
    const redirect = NextResponse.redirect(new URL(signIn, request.url));
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|icons/|sw.js|offline.html|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
