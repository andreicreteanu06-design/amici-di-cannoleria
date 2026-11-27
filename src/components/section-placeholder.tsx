import Image from "next/image";
import Link from "next/link";
import type { Employee } from "@/lib/auth";
import { signOut } from "@/lib/auth-actions";

/** Temporary shell for sections whose functionality arrives in a later phase. */
export function SectionPlaceholder({ title, phase, employee }: { title: string; phase: string; employee?: Employee }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-surface p-8 text-center text-ink">
      <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={236} height={116} priority />
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="opacity-80">În construcție · {phase}</p>
      {employee ? (
        <form action={signOut} className="flex flex-col items-center gap-2">
          <p>
            Conectat ca <strong>{employee.displayName}</strong> ({employee.role === "admin" ? "proprietar" : "personal"})
          </p>
          <button type="submit" className="underline decoration-accent decoration-2 underline-offset-4">
            Deconectare
          </button>
        </form>
      ) : (
        <Link href="/" className="underline decoration-accent decoration-2 underline-offset-4">
          Înapoi
        </Link>
      )}
    </main>
  );
}

export function SectionLoading() {
  return <main className="flex flex-1 items-center justify-center p-8 text-ink">Se încarcă…</main>;
}
