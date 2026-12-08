"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { rotateCustomerQr, setCustomerStatus } from "@/lib/admin-actions";
import type { AdminResult } from "@/lib/admin-view";
import { danger, field, Notice, primary, secondary } from "./ui";

type Pending = "block" | "unblock" | "rotate" | null;

/** Owner actions on one customer: block / unblock (with a reason) and a new QR code, each confirmed first. */
export function CustomerAdmin({ customerId, status, hasCard }: { customerId: string; status: string; hasCard: boolean }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<Pending>(null);
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<AdminResult | null>(null);
  const [pending, start] = useTransition();

  const run = (action: () => Promise<AdminResult>) =>
    start(async () => {
      const r = await action();
      setResult(r);
      if (r.ok) {
        setConfirming(null);
        setReason("");
        router.refresh();
      }
    });

  const open = (p: Pending) => (setResult(null), setConfirming(p));
  if (status === "anonymized") return <p className="text-ink/72">Cont anonimizat: nu se mai poate modifica.</p>;

  return (
    <div className="flex flex-col gap-4">
      {result && <Notice tone={result.ok ? "success" : "error"}>{result.message}</Notice>}

      {confirming === "block" ? (
        <div role="group" aria-label="Confirmare blocare" className="flex flex-col gap-3 rounded-2xl border-2 border-ink p-5">
          <p className="font-display text-lg font-semibold tracking-[-0.01em]">Blochezi acest client?</p>
          <p className="leading-relaxed text-ink/72">
            Nu va mai putea primi ștampile sau recompense și va vedea că are cardul suspendat. Istoricul și soldul rămân neschimbate; îl poți debloca oricând.
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="font-medium">Motivul (îl vede doar proprietarul)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={field} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={pending} onClick={() => setConfirming(null)}>
              Renunță
            </button>
            <button
              type="button"
              className={danger}
              disabled={pending || reason.trim().length < 3}
              onClick={() => run(() => setCustomerStatus({ customerId, status: "blocked", reason }))}
            >
              {pending ? "Se salvează…" : "Blochează"}
            </button>
          </div>
        </div>
      ) : confirming === "unblock" ? (
        <div role="group" aria-label="Confirmare deblocare" className="flex flex-col gap-3 rounded-2xl border-2 border-ink p-5">
          <p className="font-display text-lg font-semibold tracking-[-0.01em]">Deblochezi acest client?</p>
          <p className="leading-relaxed text-ink/72">Poate primi din nou ștampile și recompense, cu soldul pe care îl avea.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={pending} onClick={() => setConfirming(null)}>
              Renunță
            </button>
            <button type="button" className={primary} disabled={pending} onClick={() => run(() => setCustomerStatus({ customerId, status: "active", reason: "" }))}>
              {pending ? "Se salvează…" : "Deblochează"}
            </button>
          </div>
        </div>
      ) : confirming === "rotate" ? (
        <div role="group" aria-label="Confirmare cod nou" className="flex flex-col gap-3 rounded-2xl border-2 border-ink p-5">
          <p className="font-display text-lg font-semibold tracking-[-0.01em]">Schimbi codul QR al clientului?</p>
          <p className="leading-relaxed text-ink/72">
            Codul vechi nu mai funcționează din acest moment, inclusiv pe telefonul clientului până reîncarcă pagina cardului. Ștampilele rămân.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={pending} onClick={() => setConfirming(null)}>
              Renunță
            </button>
            <button type="button" className={primary} disabled={pending} onClick={() => run(() => rotateCustomerQr({ customerId }))}>
              {pending ? "Se schimbă…" : "Schimbă codul"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {hasCard && (
            <button type="button" className={secondary} onClick={() => open("rotate")}>
              Schimbă codul QR
            </button>
          )}
          {status === "blocked" ? (
            <button type="button" className={secondary} onClick={() => open("unblock")}>
              Deblochează
            </button>
          ) : (
            <button type="button" className={danger} onClick={() => open("block")}>
              Blochează clientul
            </button>
          )}
        </div>
      )}
    </div>
  );
}
