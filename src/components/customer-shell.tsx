import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Layout for customer pages: slim header (logo, then a link to the other account page),
 * one narrow mobile-first column, and the exclusivity line on every page.
 */
export function CustomerShell({ children, nav, initial }: { children: ReactNode; nav?: "card" | "profile"; initial?: string }) {
  return (
    <div className="flex flex-1 flex-col items-center bg-surface text-ink">
      <header className="flex w-full max-w-md items-center justify-between gap-3 px-5 pt-[max(1rem,env(safe-area-inset-top))]">
        <Link href={nav ? "/card" : "/"} aria-label="Cannoleria – pagina principală" className="-ml-1 rounded-lg p-1">
          <Image src="/brand/logo-cannoleria.png" alt="Cannoleria – La tradizione continua" width={176} height={87} priority className="h-auto w-[136px] min-[360px]:w-[152px]" />
        </Link>
        {nav === "card" && (
          <Link
            href="/card/profil"
            aria-label="Profil și confidențialitate"
            className="grid size-11 place-items-center rounded-full bg-ink/[0.06] font-display text-base font-semibold transition-transform duration-150 ease-out active:scale-95"
          >
            {initial ?? <UserIcon />}
          </Link>
        )}
        {nav === "profile" && (
          <Link href="/card" className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-medium hover:bg-ink/5">
            <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 5 8 12l7 7" />
            </svg>
            Cardul meu
          </Link>
        )}
      </header>
      <main className="flex w-full max-w-md flex-1 flex-col gap-7 px-5 pt-6 pb-8">{children}</main>
      <footer className="w-full max-w-md px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <p className="flex items-start gap-2 border-t border-ink/10 pt-4 text-sm leading-snug text-ink/70">
          <PinIcon />
          <span>
            <strong className="font-semibold text-ink">Doar la Cannoleria Titulescu.</strong> Cardul Amici di Cannoleria și ofertele lui nu sunt
            valabile în alte locații Cannoleria.
          </span>
        </p>
      </footer>
    </div>
  );
}

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c1.2-3.2 3.9-5 7-5s5.8 1.8 7 5" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0">
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.25" />
    </svg>
  );
}

export function CustomerLoading() {
  return (
    <CustomerShell>
      <div role="status" aria-label="Se încarcă" className="flex flex-col gap-5">
        <div className="h-9 w-40 animate-pulse rounded-lg bg-ink/[0.06] motion-reduce:animate-none" />
        <div className="aspect-[1.25] w-full animate-pulse rounded-3xl bg-ink/[0.08] motion-reduce:animate-none" />
      </div>
    </CustomerShell>
  );
}

/** Page title in the display face. */
export const titleClass = "font-display text-[2rem] leading-[1.08] font-bold tracking-[-0.025em] [text-wrap:balance]";
export const leadClass = "text-[1.0625rem] leading-relaxed text-ink/75";
export const linkClass = "font-medium underline decoration-accent decoration-2 underline-offset-4";
/** Text field: 52px, 14px corners, as in the sign-up form. */
export const fieldClass =
  "min-h-[3.25rem] w-full rounded-[14px] border border-ink/20 bg-surface px-4 text-[1.0625rem] transition-[border-color,box-shadow] duration-150 placeholder:text-ink/72 hover:border-ink/35 aria-[invalid=true]:border-red-700";
/** Inset grouped list, as in iOS settings: one tinted block, rows divided by hairlines. */
export const groupClass = "overflow-hidden rounded-2xl bg-ink/[0.04]";
export const buttonClass =
  "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-[14px] bg-ink px-5 text-[1.0625rem] font-semibold text-surface transition-[transform,opacity] duration-150 ease-out active:scale-[0.98] disabled:opacity-50";
