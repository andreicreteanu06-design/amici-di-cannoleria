"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buttonClass, linkClass } from "@/components/customer-shell";
import { rotateMyQrCode } from "@/lib/customer-actions";

/** "Schimbă codul": two steps, then the page reloads the new code from the server. */
export function RotateCode() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const rotate = () =>
    start(async () => {
      const r = await rotateMyQrCode();
      setResult(r);
      setConfirming(false);
      if (r.ok) router.refresh();
    });

  return (
    <div className="mt-3 flex flex-col gap-3">
      <p className="text-sm text-ink/72">
        Dacă ți-ai pierdut telefonul sau cineva a văzut codul, schimbă-l. Codul vechi nu mai funcționează, iar ștampilele rămân pe card.
      </p>
      {result && (
        <p role={result.ok ? "status" : "alert"} className={`rounded-xl p-3 text-sm ${result.ok ? "bg-accent/15" : "bg-red-50 text-red-900"}`}>
          {result.message}
        </p>
      )}
      {confirming ? (
        <div role="group" aria-label="Confirmare" className="flex flex-col gap-2">
          <button type="button" className={buttonClass} disabled={pending} onClick={rotate}>
            {pending ? "Se schimbă…" : "Da, schimbă codul"}
          </button>
          <button type="button" className={`${linkClass} min-h-11`} disabled={pending} onClick={() => setConfirming(false)}>
            Renunță
          </button>
        </div>
      ) : (
        <button type="button" className={`${linkClass} min-h-11 self-center`} onClick={() => (setResult(null), setConfirming(true))}>
          Schimbă codul
        </button>
      )}
    </div>
  );
}
