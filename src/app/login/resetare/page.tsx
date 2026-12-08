import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ResetRequestForm } from "../password-forms";

export const metadata: Metadata = { title: "Parolă nouă · Amici di Cannoleria" };

export default function ResetPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-surface p-8 text-ink">
      <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={236} height={116} priority />
      <h1 className="text-2xl font-semibold">Ai uitat parola?</h1>
      <p className="max-w-sm text-center text-ink/72">Scrie emailul contului de angajat. Îți trimitem un link cu care alegi o parolă nouă.</p>
      <ResetRequestForm />
      <Link href="/login" className="font-medium underline decoration-accent decoration-2 underline-offset-4">
        Înapoi la autentificare
      </Link>
    </main>
  );
}
