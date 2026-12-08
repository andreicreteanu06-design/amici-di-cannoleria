import type { ReactNode } from "react";
import { AlertIcon, CheckIcon } from "@/components/staff/icons";
import type { AdminProgram } from "@/lib/admin-view";
import { programSteps, STATUS_LABEL } from "@/lib/admin-view";

/** Shared pieces of the owner dashboard, in the Phase 5 vocabulary. */

export const primary =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent px-5 font-semibold text-ink transition-[transform,background-color] duration-150 ease-out hover:bg-accent-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-ink/10 disabled:text-ink/50 disabled:active:scale-100";
export const secondary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-ink/20 bg-surface px-4 font-medium text-ink transition-[transform,background-color] duration-150 ease-out hover:bg-ink/5 active:scale-[0.98] disabled:opacity-50";
export const danger =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-700/40 bg-surface px-4 font-medium text-red-900 transition-[transform,background-color] duration-150 ease-out hover:bg-red-50 active:scale-[0.98] disabled:opacity-50";
export const field =
  "min-h-12 w-full rounded-xl border border-ink/25 bg-surface px-4 text-base text-ink tabular-nums placeholder:text-ink/72 aria-[invalid=true]:border-red-700";

export function PageHeader({ title, lead, action }: { title: string; lead?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex max-w-2xl flex-col gap-1.5">
        <h1 className="font-display text-[2rem] leading-[1.08] font-bold tracking-[-0.025em]">{title}</h1>
        {lead && <p className="leading-relaxed text-ink/72">{lead}</p>}
      </div>
      {action}
    </div>
  );
}

export function Panel({ title, children, aside }: { title?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-ink/12 bg-surface p-5 sm:p-6">
      {(title || aside) && (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          {title && <h2 className="font-display text-xl font-semibold tracking-[-0.01em]">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Notice({ tone, children }: { tone: "success" | "error" | "neutral"; children: ReactNode }) {
  const cls = tone === "error" ? "bg-red-50 text-red-900" : tone === "success" ? "bg-accent/15 text-ink" : "bg-ink/5 text-ink";
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-xl p-4 ${cls}`}>
      {tone === "error" ? <AlertIcon className="mt-0.5 shrink-0" /> : tone === "success" ? <CheckIcon className="mt-0.5 shrink-0" /> : null}
      <span>{children}</span>
    </p>
  );
}

/** Loading placeholder shaped like a dashboard page: title, the lifecycle card (overview and program only), a row of cells. */
export function AdminLoading({ card = false }: { card?: boolean }) {
  const block = "animate-pulse rounded-2xl bg-ink/[0.06] motion-reduce:animate-none";
  return (
    <div role="status" aria-label="Se încarcă" className="flex flex-col gap-6">
      <div className={`h-9 w-56 ${block}`} />
      {card && <div className={`h-52 rounded-[28px] ${block}`} />}
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-36 ${block}`} />
        ))}
      </div>
    </div>
  );
}

export function LoadError({ what }: { what: string }) {
  return <Notice tone="error">{`Nu am putut încărca ${what}. Reîncarcă pagina; dacă se repetă, verifică legătura cu Supabase.`}</Notice>;
}

export function StatusChip({ status }: { status: AdminProgram["status"] | null }) {
  const cls = status === "active" ? "bg-accent text-ink" : status === "paused" ? "bg-surface/15 text-surface" : "bg-surface/10 text-surface/85";
  return <span className={`rounded-full px-3 py-1 text-sm font-semibold ${cls}`}>{status ? STATUS_LABEL[status] : "Neconfigurat"}</span>;
}

/** "Neconfigurat" marker for a rule the owner has not set. */
export const Unset = () => <span className="rounded-md bg-ink/[0.06] px-2 py-0.5 text-sm font-medium text-ink/72">Neconfigurat</span>;

/**
 * The signature of the dashboard: the program's lifecycle on the graphite card, steps filling in
 * as the owner completes them, and the one next thing to do.
 */
export function LifecycleCard({ program, action }: { program: AdminProgram | null; action?: ReactNode }) {
  const steps = programSteps(program);
  const nextIndex = steps.findIndex((s) => !s.done);
  const next =
    !program
      ? "Începe prin a scrie regulile programului. Nimic nu pornește până nu aprobi tu."
      : program.status === "active"
        ? "Programul rulează. Personalul dă ștampile și recompense după regulile aprobate."
        : program.status === "paused"
          ? "Programul e în pauză: nu se dau ștampile sau recompense. Îl poți relua sau trece în ciornă ca să schimbi regulile."
          : nextIndex === 1
            ? "Mai lipsește numărul de ștampile pentru card complet."
            : nextIndex === 2
              ? "Mai lipsește cel puțin o recompensă activă."
              : "Regulile și recompensele sunt gata. Verifică-le și aprobă programul ca să pornească.";

  return (
    <section
      aria-label="Parcursul programului de fidelitate"
      className="flex flex-col gap-6 rounded-[28px] bg-ink p-6 text-surface [&_:focus-visible]:outline-surface shadow-[0_24px_44px_-24px_rgb(45_45_45/0.7),0_2px_6px_rgb(45_45_45/0.18)] sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-sm text-surface/72">Programul de fidelitate</span>
          <span className="font-display text-[1.75rem] leading-tight font-bold tracking-[-0.02em]">{program?.name ?? "Amici di Cannoleria"}</span>
        </div>
        <StatusChip status={program?.status ?? null} />
      </div>

      <p className="-mb-3 text-sm text-surface/85 sm:hidden">
        {nextIndex === -1 ? "Toți pașii sunt gata" : `Pasul ${nextIndex + 1} din ${steps.length}: ${steps[nextIndex].label}`}
      </p>
      <ol className="grid grid-cols-5 gap-2" aria-label="Pași">
        {steps.map((s, i) => (
          <li key={s.id} className="flex flex-col gap-2">
            <span
              className={`h-1.5 rounded-full ${s.done ? "bg-accent" : i === nextIndex ? "bg-surface/45" : "bg-surface/15"}`}
              aria-hidden="true"
            />
            <span className={`flex items-center gap-1 text-sm leading-tight max-sm:sr-only ${s.done ? "text-surface" : "text-surface/72"}`}>
              {s.done && <CheckIcon width={14} height={14} strokeWidth={2.5} className="shrink-0 text-accent" />}
              <span>
                {s.label}
                <span className="sr-only">{s.done ? ": gata" : ": de făcut"}</span>
              </span>
            </span>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-4 border-t border-surface/12 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-xl leading-relaxed text-surface/85">{next}</p>
        {action}
      </div>
    </section>
  );
}

const number = new Intl.NumberFormat("ro-RO");
export const fmt = (n: number) => number.format(n);
const dateTime = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest" });
const dateOnly = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Bucharest" });
export const fmtDateTime = (s: string) => dateTime.format(new Date(s));
export const fmtDate = (s: string) => dateOnly.format(new Date(s));

/** A figure with its definition, so no number appears without saying what it counts. */
export function Figure({ label, value, detail, definition }: { label: string; value: string; detail?: string; definition: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-ink/[0.04] p-5">
      <span className="text-sm font-medium text-ink/72">{label}</span>
      <span className="font-display text-[2.25rem] leading-none font-bold tracking-[-0.03em] tabular-nums">{value}</span>
      {detail && <span className="text-sm text-ink tabular-nums">{detail}</span>}
      <span className="mt-1 text-xs leading-snug text-ink/72">{definition}</span>
    </div>
  );
}
