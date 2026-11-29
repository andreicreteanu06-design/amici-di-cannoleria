"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { saveReward, setRewardActive } from "@/lib/admin-actions";
import type { AdminResult, AdminReward, ProgramStatus } from "@/lib/admin-view";
import { countRo, stamps } from "@/lib/ro";
import { danger, field, Notice, primary, secondary } from "./ui";

const day = (iso: string | null, end = false) => {
  if (!iso) return "";
  // validity is stored as Bucharest midnights; the end is exclusive, so show the day before it
  const t = new Date(iso).getTime() - (end ? 86_400_000 : 0);
  return new Date(t).toLocaleDateString("en-CA", { timeZone: "Europe/Bucharest" });
};
const timesGiven = (n: number) => (n === 0 ? "neacordată încă" : n === 1 ? "acordată o dată" : `acordată de ${countRo(n, "oară", "ori")}`);
const human = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric" });

function RewardForm({ reward, onDone }: { reward: AdminReward | null; onDone: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<AdminResult | null, FormData>(saveReward, null);
  useEffect(() => {
    if (state?.ok) {
      router.refresh();
      onDone();
    }
  }, [state, router, onDone]);
  const locked = (reward?.redemptions ?? 0) > 0;

  return (
    <form action={action} className="flex flex-col gap-4 rounded-2xl border-2 border-ink p-5" noValidate>
      <p className="font-display text-lg font-semibold tracking-[-0.01em]">{reward ? "Editează recompensa" : "Recompensă nouă"}</p>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {locked && <Notice tone="neutral">A fost {timesGiven(reward!.redemptions)}, deci numele și numărul de ștampile nu se mai schimbă.</Notice>}
      <input type="hidden" name="id" value={reward?.id ?? ""} />
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Nume</span>
        <input name="name" required maxLength={100} defaultValue={reward?.name ?? ""} readOnly={locked} className={field} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Descriere (opțional)</span>
        <textarea name="description" rows={2} maxLength={300} defaultValue={reward?.description ?? ""} className={`${field} py-3`} />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Ștampile necesare</span>
          <input name="required_stamps" inputMode="numeric" required defaultValue={reward?.required_stamps ?? ""} readOnly={locked} className={field} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Valabilă de la (opțional)</span>
          <input name="valid_from" type="date" defaultValue={day(reward?.valid_from ?? null)} className={field} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Valabilă până la (opțional)</span>
          <input name="valid_until" type="date" defaultValue={day(reward?.valid_until ?? null, true)} className={field} />
        </label>
      </div>
      <p className="text-sm text-ink/72">Numele, costul și perioada le alegi tu. Datele sunt zile întregi, în ora României.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary} onClick={onDone} disabled={pending}>
          Renunță
        </button>
        <button type="submit" className={primary} disabled={pending}>
          {pending ? "Se salvează…" : reward ? "Salvează" : "Adaugă recompensa"}
        </button>
      </div>
    </form>
  );
}

export function RewardManager({ rewards, programStatus }: { rewards: AdminReward[]; programStatus: ProgramStatus | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState<AdminReward | "new" | null>(null);
  const [confirmOff, setConfirmOff] = useState<AdminReward | null>(null);
  const [result, setResult] = useState<AdminResult | null>(null);
  const [pending, start] = useTransition();
  const editable = programStatus === "draft";

  const toggle = (r: AdminReward, active: boolean) =>
    start(async () => {
      const res = await setRewardActive({ id: r.id, active });
      setResult(res);
      setConfirmOff(null);
      if (res.ok) router.refresh();
    });

  return (
    <div className="flex flex-col gap-5">
      {!programStatus && <Notice tone="neutral">Salvează întâi regulile programului; recompensele aparțin programului.</Notice>}
      {programStatus && !editable && (
        <Notice tone="neutral">
          Programul e {programStatus === "active" ? "activ" : "în pauză"}: recompensele noi și modificările se fac în ciornă. Poți oricând dezactiva o
          recompensă (de exemplu, dacă produsul s-a terminat), cât timp nu e ultima activă.
        </Notice>
      )}
      {result && <Notice tone={result.ok ? "success" : "error"}>{result.message}</Notice>}

      {editing ? (
        <RewardForm reward={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
      ) : (
        editable && (
          <div>
            <button type="button" className={primary} onClick={() => (setResult(null), setEditing("new"))}>
              Adaugă o recompensă
            </button>
          </div>
        )
      )}

      {rewards.length === 0 ? (
        <p className="rounded-2xl bg-ink/[0.04] p-6 text-center text-ink/72">
          Nicio recompensă încă. Programul are nevoie de cel puțin una activă ca să poată fi aprobat.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rewards.map((r) => {
            const from = day(r.valid_from);
            const until = day(r.valid_until, true);
            return (
              <li key={r.id} className={`ticket flex items-stretch overflow-hidden rounded-xl border border-ink/12 ${r.is_active ? "" : "opacity-75"}`}>
                <span
                  className={`grid w-14 shrink-0 place-items-center border-r border-dashed border-ink/30 font-display text-lg font-bold tabular-nums ${
                    r.is_active ? "bg-accent/25" : "bg-ink/[0.04] text-ink/72"
                  }`}
                >
                  {r.required_stamps}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {r.name}
                      {!r.is_active && <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs font-medium">Inactivă</span>}
                    </p>
                    {r.description && <p className="text-sm text-ink/72">{r.description}</p>}
                    <p className="text-sm text-ink/72 tabular-nums">
                      {stamps(r.required_stamps)} · {timesGiven(r.redemptions)}
                      {from || until ? ` · ${from ? `de la ${human(from)}` : ""}${from && until ? " " : ""}${until ? `până la ${human(until)}` : ""}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {editable && (
                      <button type="button" className={secondary} disabled={pending} onClick={() => (setResult(null), setEditing(r))}>
                        Editează
                      </button>
                    )}
                    {r.is_active ? (
                      <button type="button" className={secondary} disabled={pending} onClick={() => (setResult(null), setConfirmOff(r))}>
                        Dezactivează
                      </button>
                    ) : (
                      editable && (
                        <button type="button" className={secondary} disabled={pending} onClick={() => toggle(r, true)}>
                          Activează
                        </button>
                      )
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {confirmOff && (
        <div role="group" aria-label="Confirmare" className="flex flex-col gap-3 rounded-2xl border-2 border-ink p-5">
          <p className="font-display text-lg font-semibold tracking-[-0.01em]">Dezactivezi „{confirmOff.name}”?</p>
          <p className="leading-relaxed text-ink/72">
            Clienții nu o mai văd pe card și personalul nu o mai poate acorda. Recompensele deja acordate rămân în istoric.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={pending} onClick={() => setConfirmOff(null)}>
              Renunță
            </button>
            <button type="button" className={danger} disabled={pending} onClick={() => toggle(confirmOff, false)}>
              {pending ? "Se salvează…" : "Dezactivează"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
