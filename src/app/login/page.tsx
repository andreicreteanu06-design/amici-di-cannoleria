import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Autentificare · Amici di Cannoleria" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-surface p-8 text-ink">
      <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={236} height={116} priority />
      <h1 className="text-2xl font-semibold">Autentificare personal</h1>
      <Suspense fallback={null}>
        <LinkNotice searchParams={searchParams} />
      </Suspense>
      <LoginForm />
      <Link href="/login/resetare" className="font-medium underline decoration-accent decoration-2 underline-offset-4">
        Ai uitat parola?
      </Link>
    </main>
  );
}

async function LinkNotice({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { eroare } = await searchParams;
  if (eroare !== "link") return null;
  return (
    <p role="alert" className="w-full max-w-sm rounded-md bg-red-50 p-4 text-red-900">
      Linkul pentru parolă nouă nu mai este valabil. Cere unul nou.
    </p>
  );
}
