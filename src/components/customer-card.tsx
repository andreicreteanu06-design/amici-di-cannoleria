import QRCode from "qrcode";
import { CardStack, type StackCard } from "@/components/card-stack";
import { CopyButton } from "@/components/copy-button";
import { RotateCode } from "@/components/rotate-code";
import { groupClass } from "@/components/customer-shell";
import type { CardReward, CardView } from "@/lib/card-view";
import type { CardData } from "@/lib/customer";
import { groupQrToken } from "@/lib/qr-token";
import { countRo, signedDelta, stamps } from "@/lib/ro";

const TYPE_LABELS: Record<string, string> = {
  earn: "Ștampilă la vizită",
  signup_bonus: "Bonus de înscriere",
  redemption: "Recompensă primită",
  reversal: "Corecție",
  expiry: "Ștampile expirate",
};

const dateTime = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest" });

/** The QR holds only the card's random token: no phone, email or database id. */
async function qrDataUrl(token: string) {
  const svg = await QRCode.toString(token, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#2d2d2d", light: "#ffffff" } });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** The next reward the customer is working towards, or the first one they can take now. */
function nextReward(view: Extract<CardView, { rewards: CardReward[] }>, balance: number) {
  const ready = view.rewards.find((r) => r.available);
  if (ready) return { reward: ready, missing: 0 };
  const ahead = view.rewards.find((r) => r.required_stamps > balance);
  return ahead ? { reward: ahead, missing: ahead.required_stamps - balance } : null;
}

const columns = (n: number) => Math.ceil(n / Math.ceil(n / 5)); // balanced rows of at most five: 8 = 4 + 4

export async function CustomerCard({ data }: { data: CardData }) {
  const { card, view, balance, transactions } = data;
  const firstName = data.customer.fullName.split(" ")[0];
  const qr = card ? await qrDataUrl(card.qrToken) : null;
  const live = view.state !== "draft" ? view : null;
  const next = live ? nextReward(live, balance) : null;
  const threshold = live?.threshold ?? null;

  const stampCard: StackCard = {
    id: "stampile",
    tone: "dark",
    title: "Ștampilele tale",
    hint: live ? (threshold ? `${balance} din ${threshold}` : stamps(balance)) : "Programul se pregătește",
    icon: <StampIcon />,
    body: (
      <div className="flex flex-col gap-5 p-6">
        <div className="flex items-start justify-between gap-3 text-sm">
          <span className="font-display text-base font-semibold whitespace-nowrap tracking-[-0.01em]">Amici di Cannoleria</span>
          <span className="text-right leading-tight text-surface/72">Cannoleria Titulescu</span>
        </div>

        {!live ? (
          <div className="flex flex-col gap-2 py-2">
            <p className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] [text-wrap:balance]">Cardul tău e activ.</p>
            <p className="leading-relaxed text-surface/75">
              Programul de ștampile se pregătește. Când pornește, ștampilele tale apar aici, pe card.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-end justify-between gap-3">
              <p className="flex items-baseline gap-2.5" aria-label={threshold ? `${balance} din ${stamps(threshold)}` : stamps(balance)}>
                <span className="font-display text-[4.5rem] leading-[0.85] font-bold tracking-[-0.045em] tabular-nums">{balance}</span>
                <span className="text-[1.0625rem] text-surface/70">{threshold ? `din ${stamps(threshold)}` : stamps(balance).replace(/^\d+ /, "")}</span>
              </p>
              {live.state === "paused" && <span className="rounded-full bg-surface/12 px-3 py-1 text-sm font-medium">În pauză</span>}
            </div>

            {threshold ? (
              <ol aria-hidden="true" className="grid justify-between gap-3" style={{ gridTemplateColumns: `repeat(${columns(threshold)}, minmax(0, 3.5rem))` }}>
                {Array.from({ length: threshold }, (_, i) =>
                  i < Math.min(balance, threshold) ? (
                    <li key={i} className="grid aspect-square place-items-center rounded-full bg-accent text-ink">
                      <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round">
                        <path d="m5 12.5 4.5 4.5L19 7.5" />
                      </svg>
                    </li>
                  ) : (
                    <li key={i} className="aspect-square rounded-full border-2 border-dashed border-surface/25" />
                  ),
                )}
              </ol>
            ) : null}

            <p
              className={
                next && !next.missing && live.state === "active"
                  ? "-mx-2 rounded-2xl bg-accent px-4 py-3.5 leading-snug text-ink"
                  : "border-t border-surface/12 pt-4 leading-snug text-surface/80"
              }
            >
              {live.state === "paused" ? (
                "Programul Amici di Cannoleria e în pauză. Ștampilele tale rămân pe card și nu expiră cât durează pauza."
              ) : next?.missing ? (
                <>
                  Mai ai <strong className="font-semibold text-surface">{stamps(next.missing)}</strong> până la{" "}
                  <strong className="font-semibold text-surface">{next.reward.name}</strong>.
                </>
              ) : next ? (
                <>
                  <strong className="font-semibold">{next.reward.name}</strong> te așteaptă. Cere recompensa la casă.
                </>
              ) : live.remaining ? (
                `Îți mai trebuie ${stamps(live.remaining)} pentru cardul complet.`
              ) : (
                "Ai cardul complet."
              )}
            </p>
            {live.expiryDays && (
              <p className="-mt-2 text-sm text-surface/72">
                Ștampilele expiră după {countRo(live.expiryDays, "zi", "zile")} fără nicio vizită.
              </p>
            )}
          </>
        )}
      </div>
    ),
  };

  const qrCard: StackCard = {
    id: "cod",
    tone: "light",
    title: "Arată codul la casă",
    hint: card ? `Card nr. ${card.id.slice(0, 8).toUpperCase()}` : "Cardul nu este activ",
    icon: qr ? (
      // eslint-disable-next-line @next/next/no-img-element -- generated data URL
      <img src={qr} alt="" width={40} height={40} className="size-10 rounded-md bg-white p-0.5" />
    ) : (
      <QrIcon />
    ),
    body:
      card && qr ? (
        <div className="flex flex-col items-center gap-4 p-6 text-center">
          <h2 className="font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.015em]">Arată codul la casă</h2>
          {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL, nothing to optimize */}
          <img src={qr} alt="Codul QR al cardului tău" width={232} height={232} className="size-[232px] rounded-xl bg-white p-2" />
          <p className="max-w-[18rem] leading-relaxed text-ink/75">Personalul îl scanează și îți pune ștampila.</p>
          <p className="text-sm text-ink/72">
            <span className="font-medium text-ink">{data.customer.fullName}</span> · <span className="tabular-nums">Card nr. {card.id.slice(0, 8).toUpperCase()}</span>
          </p>
          <p className="inline-flex items-center gap-1.5 rounded-full bg-ink/[0.06] px-3 py-1.5 text-sm font-medium">
            <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
              <circle cx="12" cy="10" r="2.25" />
            </svg>
            Valabil doar la Cannoleria Titulescu
          </p>
          <details className="group w-full text-left">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1.5 [&::-webkit-details-marker]:hidden">
              <span className="underline decoration-accent decoration-2 underline-offset-4">Codul nu se scanează?</span>
              <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform duration-200 group-open:rotate-180">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              <p className="text-sm text-ink/70">Citește-l sau arată-l personalului. Nu-l trimite altcuiva: cine are codul poate folosi cardul.</p>
              <p className="rounded-xl bg-ink/[0.05] p-3 text-center font-mono text-base leading-relaxed break-words">{groupQrToken(card.qrToken)}</p>
              <CopyButton text={card.qrToken} label="Copiază codul" />
            </div>
          </details>
          <details className="group w-full text-left">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1.5 [&::-webkit-details-marker]:hidden">
              <span className="underline decoration-accent decoration-2 underline-offset-4">Codul a ajuns la altcineva?</span>
              <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform duration-200 group-open:rotate-180">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <RotateCode />
          </details>
        </div>
      ) : (
        <p role="alert" className="p-6">
          Cardul tău nu este activ. Vorbește cu personalul Cannoleria Titulescu.
        </p>
      ),
  };

  const rewards = live?.rewards ?? [];
  const rewardCard: StackCard | null = rewards.length
    ? {
        id: "recompense",
        tone: "light",
        title: "Recompense",
        hint: next ? (next.missing ? `Următoarea: ${next.reward.name}` : `${next.reward.name} te așteaptă`) : `${rewards.length} în program`,
        icon: next ? (
          <span className="font-display text-lg font-bold tabular-nums">{next.reward.required_stamps}</span>
        ) : (
          <GiftIcon />
        ),
        body: (
          <div className="flex flex-col gap-4 p-6">
            <h2 className="font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.015em]">Recompense</h2>
            <ul className="flex flex-col gap-2.5">
              {rewards.map((r) => (
                <li key={r.id} className="ticket flex items-stretch overflow-hidden rounded-xl border border-ink/12">
                  <span
                    className={`grid w-14 shrink-0 place-items-center border-r border-dashed border-ink/30 font-display text-lg font-bold tabular-nums ${
                      r.available ? "bg-accent/25" : "bg-ink/[0.04] text-ink/72"
                    }`}
                  >
                    {r.required_stamps}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5 py-3 pr-3 pl-3.5">
                    <span className="font-medium">{r.name}</span>
                    {r.description && <span className="text-sm text-ink/70">{r.description}</span>}
                    <span className="text-sm text-ink/70">
                      {r.available
                        ? "Disponibilă. Cere-o la casă."
                        : live?.state === "paused"
                          ? "Indisponibilă cât timp programul e în pauză"
                          : `La ${stamps(r.required_stamps)}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ),
      }
    : null;

  return (
    <>
      <h1 className="font-display text-[2.125rem] leading-none font-bold tracking-[-0.03em]">Ciao, {firstName}</h1>

      <CardStack cards={[stampCard, qrCard, ...(rewardCard ? [rewardCard] : [])]} />

      <section aria-labelledby="history-title" className="flex flex-col gap-3">
        <h2 id="history-title" className="font-display text-xl font-semibold tracking-[-0.01em]">
          Vizitele tale
        </h2>
        {transactions.length === 0 ? (
          <p className="text-ink/70">Aici apar ștampilele și recompensele de la fiecare vizită.</p>
        ) : (
          <ul className={`${groupClass} divide-y divide-ink/[0.08]`}>
            {transactions.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                <span className="min-w-0">
                  <span className="block font-medium">
                    {t.type === "reversal" && t.delta === 0 ? "Corecție fără efect asupra soldului" : (TYPE_LABELS[t.type] ?? t.type)}
                  </span>
                  <span className="block text-sm text-ink/72 tabular-nums">{dateTime.format(new Date(t.created_at))}</span>
                </span>
                <span className={`font-display text-lg font-semibold tabular-nums ${t.delta > 0 ? "" : "text-ink/72"}`}>
                  {signedDelta(t.delta)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function StampIcon() {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="m8.5 12.2 2.4 2.4 4.6-4.8" />
    </svg>
  );
}

function QrIcon() {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <path d="M14 14h2v2h-2zM18 18h2v2M14 18v2" />
    </svg>
  );
}

function GiftIcon() {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="9" width="16" height="11" rx="1.5" />
      <path d="M3 9h18M12 9v11M12 9c-1.5-3-5-4-5-1.5S10 9 12 9Zm0 0c1.5-3 5-4 5-1.5S14 9 12 9Z" />
    </svg>
  );
}
