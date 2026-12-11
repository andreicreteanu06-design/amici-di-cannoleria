import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { linkClass } from "@/components/customer-shell";
import { AuthFrame } from "./auth-frame";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Autentificare · Amici di Cannoleria" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthFrame title="Autentificare personal">
      <Suspense fallback={null}>
        <LinkNotice searchParams={searchParams} />
      </Suspense>
      <LoginForm />
      <Link href="/login/resetare" className={`${linkClass} inline-flex min-h-11 items-center self-center`}>
        Ai uitat parola?
      </Link>
    </AuthFrame>
  );
}

async function LinkNotice({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { eroare, parola } = await searchParams;
  if (parola === "schimbata") {
    return (
      <p role="status" className="rounded-2xl bg-accent/15 p-4">
        Parola a fost schimbată. Intră cu parola nouă.
      </p>
    );
  }
  if (eroare !== "link") return null;
  return (
    <p role="alert" className="rounded-2xl bg-red-50 p-4 text-red-900">
      Linkul pentru parolă nouă nu mai este valabil. Cere unul nou.
    </p>
  );
}
