"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { saveProgram, setProgramStatus } from "@/lib/admin-actions";
import type { AdminProgram, AdminResult } from "@/lib/admin-view";
import { formatLei } from "@/lib/admin-view";
import { stamps } from "@/lib/ro";
import { danger, field, Notice, primary, secondary, Unset } from "./ui";

type Field = { name: keyof Rules; label: string; hint: string; suffix: string; inputMode: "numeric" | "decimal"; max: number };
type Rules = { stamp_threshold: string; min_receipt_amount: string; expiry_days: string; min_minutes: string; signup_bonus: string };

const FIELDS: Field[] = [
  { name: "stamp_threshold", label: "Ștampile pentru card complet", hint: "Obligatoriu pentru activare. Clientul vede progresul față de acest număr.", suffix: "ștampile", inputMode: "numeric", max: 100 },
  { name: "min_receipt_amount", label: "Suma minimă pe bon", hint: "Gol = orice bon primește ștampilă.", suffix: "lei", inputMode: "decimal", max: 100000 },
  { name: "min_minutes", label: "Timp minim între două ștampile", hint: "Gol = fără limită. Protejează de ștampile repetate la aceeași vizită.", suffix: "minute", inputMode: "numeric", max: 1440 },
  { name: "expiry_days", label: "Expirarea ștampilelor", hint: "Gol = nu expiră. Altfel, soldul expiră după atâtea zile fără vizită. Zilele cu programul oprit nu se numără.", suffix: "zile", inputMode: "numeric", max: 3650 },
  { name: "signup_bonus", label: "Ștampile cadou la înscriere", hint: "Gol = fără bonus. Trebuie să fie mai puține decât pentru card complet.", suffix: "ștampile", inputMode: "numeric", max: 100 },
];

const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

/** The rule values as the owner set them, for read-only display and the approval summary. */
export function RuleSummary({ program }: { program: AdminProgram }) {
  const rows: [string, string | null][] = [
    ["Ștampile pentru card complet", program.stamp_threshold ? stamps(program.stamp_threshold) : null],
    ["Suma minimă pe bon", program.min_receipt_amount !== null ? formatLei(Number(program.min_receipt_amount)) : "Orice bon"],
    ["Timp minim între ștampile", program.min_minutes_between_stamps ? `${program.min_minutes_between_stamps} minute` : "Fără limită"],
    ["Expirarea ștampilelor", program.stamp_inactivity_expiry_days ? `după ${program.stamp_inactivity_expiry_days} zile fără vizită` : "Nu expiră"],
    ["Bonus la înscriere", program.signup_bonus_stamps ? stamps(program.signup_bonus_stamps) : "Fără bonus"],
    ["Recompense active", program.active_rewards ? String(program.active_rewards) : null],
  ];
  return (
    <dl className="divide-y divide-ink/[0.08] overflow-hidden rounded-2xl bg-ink/[0.04]">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-3">
          <dt className="text-ink/72">{k}</dt>
          <dd className="text-right font-medium whitespace-nowrap tabular-nums">{v ?? <Unset />}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ProgramForm({ program }: { program: AdminProgram | null }) {
  const [state, action, pending] = useActionState<AdminResult<AdminProgram> | null, FormData>(saveProgram, null);
  const current = state?.ok ? state.data : program;
  const locked = current !== null && current.status !== "draft";
  const values: Rules = {
    stamp_threshold: str(current?.stamp_threshold),
    min_receipt_amount: str(current?.min_receipt_amount),
    expiry_days: str(current?.stamp_inactivity_expiry_days),
    min_minutes: str(current?.min_minutes_between_stamps),
    signup_bonus: str(current?.signup_bonus_stamps),
  };

  if (locked) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="neutral">
          {current.status === "active"
            ? "Regulile sunt aprobate și blocate cât timp programul e activ. Ca să le schimbi: pune programul pe pauză, treci-l în ciornă, modifică, apoi aprobă din nou."
            : "Regulile sunt aprobate și blocate cât timp programul e în pauză. Ca să le schimbi: treci programul în ciornă, modifică, apoi aprobă din nou."}
        </Notice>
        <RuleSummary program={current} />
      </div>
    );
  }

  return (
    <form action={action} key={current?.updated_at ?? "new"} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="expected_updated_at" value={current?.updated_at ?? ""} />
      {state && <Notice tone={state.ok ? "success" : "error"}>{state.ok ? state.message : state.message}</Notice>}
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Numele programului</span>
        <input name="name" required maxLength={100} defaultValue={current?.name ?? "Amici di Cannoleria"} className={field} />
      </label>
      <div className="grid gap-5 md:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.name} className="flex flex-col gap-1.5">
            <span className="font-medium">{f.label}</span>
            <span className="relative">
              <input
                name={f.name}
                inputMode={f.inputMode}
                autoComplete="off"
                defaultValue={values[f.name]}
                aria-describedby={`${f.name}-hint`}
                className={`${field} pr-24`}
              />
              <span className="pointer-events-none absolute inset-y-0 right-4 grid place-items-center text-sm text-ink/72">{f.suffix}</span>
            </span>
            <span id={`${f.name}-hint`} className="text-sm leading-snug text-ink/72">
              {values[f.name] === "" && (
                <>
                  <Unset />{" "}
                </>
              )}
              {f.hint}
            </span>
          </label>
        ))}
      </div>
      <p className="text-sm text-ink/72">Valorile le alegi tu; aplicația nu propune reguli. Salvarea păstrează programul în ciornă, fără să-l pornească.</p>
      <div>
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Se salvează…" : "Salvează în ciornă"}
        </button>
      </div>
    </form>
  );
}

type Action = "approve_and_activate" | "pause" | "resume" | "to_draft";
const CONFIRM: Record<Action, { title: string; body: string; cta: string; tone: "primary" | "danger" }> = {
  approve_and_activate: {
    title: "Aprobi aceste reguli și pornești programul?",
    body: "De acum, personalul poate da ștampile și recompense după regulile de mai sus, iar clienții le văd pe card. Aprobarea se salvează cu numele tău.",
    cta: "Aprob și pornesc",
    tone: "primary",
  },
  pause: {
    title: "Pui programul pe pauză?",
    body: "Personalul nu mai poate da ștampile sau recompense până îl reiei. Clienții își păstrează ștampilele, iar zilele de pauză nu se numără la expirare.",
    cta: "Pune pe pauză",
    tone: "danger",
  },
  resume: { title: "Reiei programul?", body: "Personalul poate da din nou ștampile și recompense după regulile aprobate.", cta: "Reia programul", tone: "primary" },
  to_draft: {
    title: "Treci programul în ciornă?",
    body: "Aprobarea se anulează. Poți schimba regulile și recompensele, apoi trebuie să le aprobi din nou ca programul să pornească. O expirare nouă se aplică soldurilor încă valabile de la repornire, întreagă, nu de la ultima lor vizită.",
    cta: "Trece în ciornă",
    tone: "danger",
  },
};

/** Status changes, each behind an explicit confirmation panel. */
export function ProgramStatusPanel({ program }: { program: AdminProgram | null }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<Action | null>(null);
  const [result, setResult] = useState<AdminResult<AdminProgram> | null>(null);
  const [pending, start] = useTransition();

  if (!program) return <p className="text-ink/72">Salvează întâi regulile; apoi poți aproba programul de aici.</p>;

  const ready = Boolean(program.stamp_threshold) && program.active_rewards > 0;
  const actions: Action[] =
    program.status === "draft" ? ["approve_and_activate"] : program.status === "active" ? ["pause"] : ["resume", "to_draft"];

  const run = (a: Action) =>
    start(async () => {
      const r = await setProgramStatus({ action: a, expected_updated_at: program.updated_at });
      setResult(r);
      setConfirming(null);
      if (r.ok) router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      {result && <Notice tone={result.ok ? "success" : "error"}>{result.message}</Notice>}
      {program.status === "draft" && !ready && (
        <Notice tone="neutral">
          Programul poate fi aprobat după ce ai {program.stamp_threshold ? "" : "numărul de ștampile pentru card complet"}
          {!program.stamp_threshold && !program.active_rewards ? " și " : ""}
          {program.active_rewards ? "" : "cel puțin o recompensă activă"}.
        </Notice>
      )}
      {program.approved_at && program.approved_by && (
        <p className="text-sm text-ink/72">
          Aprobat de {program.approved_by} pe {new Date(program.approved_at).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "long", timeStyle: "short" })}.
        </p>
      )}

      {confirming ? (
        <div role="group" aria-label="Confirmare" className="flex flex-col gap-4 rounded-2xl border-2 border-ink p-5">
          <p className="font-display text-lg font-semibold tracking-[-0.01em]">{CONFIRM[confirming].title}</p>
          {confirming === "approve_and_activate" && <RuleSummary program={program} />}
          <p className="leading-relaxed text-ink/72">{CONFIRM[confirming].body}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={pending} onClick={() => setConfirming(null)}>
              Renunță
            </button>
            <button type="button" className={CONFIRM[confirming].tone === "danger" ? danger : primary} disabled={pending} onClick={() => run(confirming)}>
              {pending ? "Se salvează…" : CONFIRM[confirming].cta}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <button
              key={a}
              type="button"
              className={a === "approve_and_activate" || a === "resume" ? primary : secondary}
              disabled={a === "approve_and_activate" && !ready}
              onClick={() => (setResult(null), setConfirming(a))}
            >
              {a === "approve_and_activate" ? "Verifică și aprobă" : CONFIRM[a].cta}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
