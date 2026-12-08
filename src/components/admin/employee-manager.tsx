"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { provisionEmployee, sendEmployeePasswordReset, setEmployeeStatus } from "@/lib/admin-actions";
import type { AdminEmployee, AdminResult } from "@/lib/admin-view";
import { danger, field, fmtDate, Notice, primary, secondary } from "./ui";

function ProvisionForm({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<AdminResult | null, FormData>(provisionEmployee, null);
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  return (
    <div className="flex flex-col gap-5 rounded-2xl border-2 border-ink p-5">
      <p className="font-display text-lg font-semibold tracking-[-0.01em]">Angajat nou</p>
      <ol className="flex list-decimal flex-col gap-2 pl-5 leading-relaxed">
        <li>
          În Supabase: <strong>Authentication → Users → Add user → Create new user</strong>. Scrie emailul angajatului, o parolă puternică și bifează
          confirmarea automată. Nu folosi „Invite user”.
        </li>
        <li>Aici: scrie același email, numele afișat la ghișeu și rolul.</li>
        <li>Dă-i parola personal. Angajatul intră pe pagina de autentificare a personalului.</li>
      </ol>
      {state && <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice>}
      <form action={action} className="grid gap-4 sm:grid-cols-[1.4fr_1fr_auto]" noValidate>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Emailul contului</span>
          <input name="email" type="email" autoComplete="off" required maxLength={200} className={field} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Nume afișat</span>
          <input name="display_name" required maxLength={100} className={field} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Rol</span>
          <select name="role" defaultValue="staff" className={field}>
            <option value="staff">Personal</option>
            <option value="admin">Proprietar</option>
          </select>
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-3">
          <button type="button" className={secondary} onClick={onDone} disabled={pending}>
            Închide
          </button>
          <button type="submit" className={primary} disabled={pending}>
            {pending ? "Se verifică…" : "Asociază contul"}
          </button>
        </div>
      </form>
      <p className="text-sm text-ink/72">
        Baza de date refuză conturile fără email și conturile de client, deci un client nu poate deveni angajat din greșeală. Rolul „Proprietar” dă acces la
        tot acest panou.
      </p>
    </div>
  );
}

export function EmployeeManager({ employees, selfId }: { employees: AdminEmployee[]; selfId: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<AdminEmployee | null>(null);
  const [result, setResult] = useState<AdminResult | null>(null);
  const [pending, start] = useTransition();

  const sendReset = (e: AdminEmployee) =>
    start(async () => {
      setResult(await sendEmployeePasswordReset({ employeeId: e.id }));
    });

  const change = (e: AdminEmployee, status: "active" | "disabled") =>
    start(async () => {
      const r = await setEmployeeStatus({ id: e.id, status });
      setResult(r);
      setConfirm(null);
      if (r.ok) router.refresh();
    });

  return (
    <div className="flex flex-col gap-5">
      {result && <Notice tone={result.ok ? "success" : "error"}>{result.message}</Notice>}
      {adding ? (
        <ProvisionForm onDone={() => setAdding(false)} />
      ) : (
        <div>
          <button type="button" className={primary} onClick={() => (setResult(null), setAdding(true))}>
            Adaugă un angajat
          </button>
        </div>
      )}

      <ul className="divide-y divide-ink/[0.08] overflow-hidden rounded-2xl border border-ink/12">
        {employees.map((e) => (
          <li key={e.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {e.display_name}
                <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-xs font-medium">{e.role === "admin" ? "Proprietar" : "Personal"}</span>
                {e.status === "disabled" && <span className="rounded-full bg-ink px-2 py-0.5 text-xs font-medium text-surface">Dezactivat</span>}
                {e.id === selfId && <span className="text-sm text-ink/72">(tu)</span>}
              </p>
              <p className="text-sm break-all text-ink/72">{e.email ?? "fără email"}</p>
              <p className="text-sm text-ink/72 tabular-nums">
                {e.stamps} ștampile · {e.redemptions} recompense date
                {e.last_operation_at ? ` · ultima operație ${fmtDate(e.last_operation_at)}` : ""} · din {fmtDate(e.created_at)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
            {e.email && e.status === "active" && (
              <button type="button" className={secondary} disabled={pending} onClick={() => sendReset(e)}>
                Trimite link pentru parolă nouă
              </button>
            )}
            {e.id !== selfId &&
              (e.status === "active" ? (
                <button type="button" className={secondary} disabled={pending} onClick={() => (setResult(null), setConfirm(e))}>
                  Dezactivează
                </button>
              ) : (
                <button type="button" className={secondary} disabled={pending} onClick={() => change(e, "active")}>
                  Reactivează
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>

      {confirm && (
        <div role="group" aria-label="Confirmare" className="flex flex-col gap-3 rounded-2xl border-2 border-ink p-5">
          <p className="font-display text-lg font-semibold tracking-[-0.01em]">Dezactivezi contul lui {confirm.display_name}?</p>
          <p className="leading-relaxed text-ink/72">
            De la următoarea acțiune nu mai poate da ștampile sau recompense și nu mai intră în aplicație. Operațiile făcute rămân în istoric. Poți reactiva
            contul oricând.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={pending} onClick={() => setConfirm(null)}>
              Renunță
            </button>
            <button type="button" className={danger} disabled={pending} onClick={() => change(confirm, "disabled")}>
              {pending ? "Se salvează…" : "Dezactivează"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
