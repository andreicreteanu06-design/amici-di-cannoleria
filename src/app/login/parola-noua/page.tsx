import type { Metadata } from "next";
import Image from "next/image";
import { NewPasswordForm } from "../password-forms";

export const metadata: Metadata = { title: "Alege parola nouă · Amici di Cannoleria" };

/** Reached from the recovery link (app/auth/confirm); the action itself checks the session. */
export default function NewPasswordPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-surface p-8 text-ink">
      <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={236} height={116} priority />
      <h1 className="text-2xl font-semibold">Alege parola nouă</h1>
      <NewPasswordForm />
    </main>
  );
}
