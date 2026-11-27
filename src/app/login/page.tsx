import type { Metadata } from "next";
import Image from "next/image";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Autentificare · Amici di Cannoleria" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-surface p-8 text-ink">
      <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={236} height={116} priority />
      <h1 className="text-2xl font-semibold">Autentificare personal</h1>
      <LoginForm />
    </main>
  );
}
