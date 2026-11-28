import QRCode from "qrcode";
import { CopyButton } from "@/components/copy-button";
import { panelClass } from "@/components/customer-shell";
import type { CardData } from "@/lib/customer";
import { groupQrToken } from "@/lib/qr-token";
import { countRo, stamps } from "@/lib/ro";

const TYPE_LABELS: Record<string, string> = {
  earn: "Ștampilă primită",
  signup_bonus: "Bonus de înscriere",
  redemption: "Recompensă folosită",
  reversal: "Corecție",
  expiry: "Ștampile expirate",
};

const dateTime = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Bucharest" });


/** The QR holds only the card's random token: no phone, email or database id. */
async function qrDataUrl(token: string) {
  const svg = await QRCode.toString(token, { type: "svg", margin: 2, errorCorrectionLevel: "M" });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function CustomerCard({ data }: { data: CardData }) {
  const { card, view, balance, transactions } = data;
  const firstName = data.customer.fullName.split(" ")[0];
  const qr = card ? await qrDataUrl(card.qrToken) : null;

  return (
    <>
      <h1 className="text-2xl font-semibold">Salut, {firstName}!</h1>

      <section aria-labelledby="qr-title" className={`${panelClass} flex flex-col items-center gap-3 text-center`}>
        <h2 id="qr-title" className="font-semibold">
          Cardul tău Amici di Cannoleria
        </h2>
        {card && qr ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL, nothing to optimize */}
            <img src={qr} alt="Codul QR al cardului tău" width={232} height={232} className="rounded-lg bg-white" />
            <p>Arată acest cod la casă când plătești.</p>
            <p className="text-sm opacity-75">
              Card nr. <span className="font-mono">{card.id.slice(0, 8).toUpperCase()}</span>
            </p>
            <details className="group w-full text-left">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1.5 [&::-webkit-details-marker]:hidden">
                <span className="underline decoration-accent decoration-2 underline-offset-4">Codul nu se scanează?</span>
                <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform duration-200 group-open:rotate-180">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </summary>
              <div className="mt-3 flex flex-col gap-3">
                <p className="text-sm opacity-80">Arată sau citește acest cod personalului. Nu-l trimite altor persoane: cine îl are poate folosi cardul.</p>
                <p className="rounded-lg bg-ink/5 p-3 text-center font-mono text-base leading-relaxed break-words">{groupQrToken(card.qrToken)}</p>
                <CopyButton text={card.qrToken} label="Copiază codul" />
              </div>
            </details>
          </>
        ) : (
          <p role="alert">Cardul tău nu este activ. Te rugăm să vorbești cu personalul Cannoleria.</p>
        )}
      </section>

      <section aria-labelledby="stamps-title" className={`${panelClass} flex flex-col gap-3`}>
        <h2 id="stamps-title" className="font-semibold">
          Ștampilele tale
        </h2>
        {view.state === "draft" ? (
          <p>Programul de fidelitate se pregătește. Cardul tău este deja activ, iar ștampilele vor apărea aici după lansare.</p>
        ) : (
          <>
            <p className="text-3xl font-semibold">{stamps(balance)}</p>
            {view.state === "paused" && (
              <p role="status">Programul este momentan în pauză. Ștampilele tale rămân în cont.</p>
            )}
            {view.state === "active" && view.threshold && (
              <>
                <div
                  role="progressbar"
                  aria-label="Progres către cardul complet"
                  aria-valuemin={0}
                  aria-valuemax={view.threshold}
                  aria-valuenow={view.progress}
                  className="h-3 w-full overflow-hidden rounded-full bg-ink/10"
                >
                  <div className="h-full rounded-full bg-accent" style={{ width: `${(view.progress / view.threshold) * 100}%` }} />
                </div>
                <p>
                  {view.progress} din {view.threshold}.{" "}
                  {view.remaining ? `Îți mai trebuie ${stamps(view.remaining)}.` : "Ai cardul complet!"}
                </p>
              </>
            )}
            {view.expiryDays && (
              <p className="text-sm opacity-75">Ștampilele expiră dacă nu ne vizitezi timp de {countRo(view.expiryDays, "zi", "zile")}.</p>
            )}
          </>
        )}
      </section>

      {view.state !== "draft" && view.rewards.length > 0 && (
        <section aria-labelledby="rewards-title" className={`${panelClass} flex flex-col gap-3`}>
          <h2 id="rewards-title" className="font-semibold">
            Recompense
          </h2>
          <ul className="flex flex-col gap-3">
            {view.rewards.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5">
                <span className="font-medium">{r.name}</span>
                {r.description && <span className="text-sm opacity-80">{r.description}</span>}
                <span className="text-sm">
                  {r.available
                    ? "Disponibilă: cere-o la casă."
                    : `${stamps(r.required_stamps)}${view.state === "paused" ? " · indisponibilă cât timp programul e în pauză" : ""}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="history-title" className={`${panelClass} flex flex-col gap-3`}>
        <h2 id="history-title" className="font-semibold">
          Activitate recentă
        </h2>
        {transactions.length === 0 ? (
          <p className="opacity-80">Nu ai încă nicio activitate pe card.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-ink/10">
            {transactions.map((t) => (
              <li key={t.id} className="flex items-baseline justify-between gap-3 py-2">
                <span>
                  {TYPE_LABELS[t.type] ?? t.type}
                  <span className="block text-sm opacity-70">{dateTime.format(new Date(t.created_at))}</span>
                </span>
                <span className="font-medium tabular-nums">{t.delta > 0 ? `+${t.delta}` : t.delta}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
