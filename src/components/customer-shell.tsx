import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

/** Layout for customer pages: logo, optional navigation, a narrow mobile-first column. */
export function CustomerShell({ children, nav = false }: { children: ReactNode; nav?: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center bg-surface text-ink">
      <header className="flex w-full max-w-md flex-col items-center gap-3 px-4 pt-6">
        <Link href="/" aria-label="Cannoleria – pagina principală">
          <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={177} height={87} priority />
        </Link>
        {nav && (
          <nav aria-label="Contul meu" className="flex gap-6 text-sm">
            <Link href="/card" className="underline decoration-accent decoration-2 underline-offset-4">
              Cardul meu
            </Link>
            <Link href="/card/profil" className="underline decoration-accent decoration-2 underline-offset-4">
              Profil și confidențialitate
            </Link>
          </nav>
        )}
      </header>
      <main className="flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-6">{children}</main>
    </div>
  );
}

export function CustomerLoading() {
  return (
    <CustomerShell>
      <p role="status" className="text-center opacity-80">
        Se încarcă…
      </p>
    </CustomerShell>
  );
}

export const linkClass = "underline decoration-accent decoration-2 underline-offset-4";
export const panelClass = "rounded-2xl border border-ink/15 p-5";
export const buttonClass =
  "w-full rounded-lg bg-ink px-4 py-3 text-base font-medium text-surface disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
