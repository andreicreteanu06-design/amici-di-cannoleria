"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reverseTransaction } from "@/lib/admin-actions";
import { adminMessage, canReverse, type AdminResult, type LedgerRow } from "@/lib/admin-view";
import { danger, field, fmtDateTime, Notice, secondary } from "./ui";

const TX_TYPE: Record<string, string> = {
  earn: "Ștampilă la vizită",
  signup_bonus: "Bonus de înscriere",
  redemption: "Recompensă",
  reversal: "Corecție",
  expiry: "Ștampile expirate",
};

/**
 * The customer's ledger on the owner's profile page. Eligible rows get "Anulează": a confirmation with a
 * required reason, then reverse_stamp_transaction appends the opposite row. One idempotency key per opened
 * confirmation, reused if the owner presses again, so a double click or retry reverses once.
 */
export function CustomerLedger({ transactions }: { transactions: LedgerRow[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ id: string; key: string } | null>(null);
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<AdminResult | null>(null);
  const [pending, start] = useTransition();

  // The owner dashboard runs over HTTPS (or localhost), where crypto.randomUUID is available.
  const ask = (id: string) => (setResult(null), setReason(""), setOpen({ id, key: crypto.randomUUID() }));
  const confirm = (id: string, key: string) =>
    start(async () => {
      let r: AdminResult;
      try {
        r = await reverseTransaction({ transactionId: id, reason, key });
      } catch {
        r = { ok: false, message: adminMessage("") }; // no answer: the same key is kept for a retry
      }
      setResult(r);
      if (r.ok) {
        setOpen(null);
        setReason("");
        router.refresh();
      }
    });

  if (transactions.length === 0) return <p className="text-ink/72">Nicio operație pe card încă.</p>;

  return (
    <div className="flex flex-col gap-3">
      {result && <Notice tone={result.ok ? "success" : "error"}>{result.message}</Notice>}
      <ul className="divide-y divide-ink/[0.08] overflow-hidden rounded-2xl border border-ink/12">
        {transactions.map((t) => (
          <li key={t.id} className="flex flex-col gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className={`font-medium ${t.reversed ? "line-through decoration-ink/40" : ""}`}>
                  {TX_TYPE[t.type] ?? t.type}
                  {t.reward ? `: ${t.reward}` : ""}
                </p>
                <p className="text-sm text-ink/72 tabular-nums">
                  {fmtDateTime(t.at)}
                  {t.employee ? ` · ${t.employee}` : ""}
                  {t.reason ? ` · ${t.reason}` : ""}
                </p>
              </div>
              {t.reversed && <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs font-medium">Anulată</span>}
              <span className={`font-display text-lg font-semibold tabular-nums ${t.delta < 0 ? "text-ink/72" : ""}`}>
                {t.delta > 0 ? `+${t.delta}` : `−${Math.abs(t.delta)}`}
              </span>
            </div>
            {canReverse(t) && open?.id !== t.id && (
              <button type="button" className={`${secondary} self-start`} disabled={pending} onClick={() => ask(t.id)}>
                Anulează
              </button>
            )}
            {open?.id === t.id && (
              <div role="group" aria-label="Confirmare anulare" className="flex flex-col gap-3 rounded-2xl border-2 border-ink p-4">
                <p className="font-display text-lg font-semibold tracking-[-0.01em]">Anulezi această operație?</p>
                <p className="leading-relaxed text-ink/72">
                  Se adaugă o corecție în registru, cu motivul tău; operația rămâne vizibilă, marcată „Anulată”. Soldul se recalculează. Anularea
                  nu se poate anula.
                </p>
                <label className="flex flex-col gap-1.5">
                  <span className="font-medium">Motivul (3–300 de caractere)</span>
                  <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={field} />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={secondary} disabled={pending} onClick={() => setOpen(null)}>
                    Renunță
                  </button>
                  <button
                    type="button"
                    className={danger}
                    disabled={pending || reason.trim().length < 3}
                    onClick={() => confirm(t.id, open.key)}
                  >
                    {pending ? "Se anulează…" : "Anulează operația"}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
