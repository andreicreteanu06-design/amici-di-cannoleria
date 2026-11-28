import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Employee } from "@/lib/auth";
import { signOut } from "@/lib/auth-actions";
import { LogoutIcon } from "./icons";

/** Staff layout: logo, who is signed in, logout, main navigation, one narrow column for phones. */
export function StaffShell({ children, employee }: { children: ReactNode; employee?: Employee }) {
  return (
    <div className="flex flex-1 flex-col bg-surface text-ink">
      <header className="border-b border-ink/10">
        <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 px-4 py-3 [@media(max-height:600px)]:py-2">
          <Image
            src="/brand/logo-cannoleria.png"
            alt="Cannoleria"
            width={176}
            height={87}
            priority
            className="h-auto w-[128px] shrink-0 min-[360px]:w-[150px] sm:w-[176px] [@media(max-height:600px)]:w-[112px]"
          />
          {employee && (
            <div className="flex min-w-0 items-center gap-2">
              <p className="min-w-0 text-right text-sm leading-tight [overflow-wrap:anywhere]">
                <span className="block font-semibold">{employee.displayName}</span>
                <span className="text-ink/70">{employee.role === "admin" ? "Proprietar" : "Personal"}</span>
              </p>
              <form action={signOut}>
                <button type="submit" aria-label="Deconectare" className="grid size-11 place-items-center rounded-xl hover:bg-ink/5 active:scale-95">
                  <LogoutIcon />
                </button>
              </form>
            </div>
          )}
        </div>
        {employee && (
          <nav aria-label="Navigare principală" className="mx-auto flex w-full max-w-xl gap-5 px-4 text-sm font-medium">
            <Link href="/staff" aria-current="page" className="inline-flex min-h-11 items-center border-b-[3px] border-accent">
              Ghișeu
            </Link>
            {employee.role === "admin" && (
              <Link href="/admin" className="inline-flex min-h-11 items-center border-b-[3px] border-transparent text-ink/70 hover:text-ink">
                Panou proprietar
              </Link>
            )}
          </nav>
        )}
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 pt-5 pb-6 [@media(max-height:600px)]:pt-3">
        <h1 className="sr-only">Ghișeu</h1>
        {children}
      </main>
    </div>
  );
}
