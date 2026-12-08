import { stamps } from "@/lib/ro";
import type { CardSummary } from "@/lib/staff-view";
import { CheckIcon } from "./icons";

/**
 * The customer as the shop's paper stamp card: one circle per stamp of the owner's threshold,
 * filled up to the balance. justAwarded marks the newest stamps for the press animation.
 */
export function StampCard({ summary, justAwarded = 0, viaPhone }: { summary: CardSummary; justAwarded?: number; viaPhone: boolean }) {
  const { customer, card, balance, program } = summary;
  const threshold = program?.stamp_threshold ?? null;
  const filled = threshold ? Math.min(balance, threshold) : 0;
  const extra = threshold ? Math.max(balance - threshold, 0) : 0;

  return (
    <section aria-label={`Cardul clientului ${customer.label}`} className="rounded-2xl border border-ink/15 bg-surface p-5 [@media(max-height:600px)]:p-4 shadow-[0_6px_20px_-12px_rgb(45_45_45/0.35)]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl leading-tight font-semibold tracking-[-0.015em]">{customer.label}</h2>
          <p className="mt-1 text-ink/70 tabular-nums">Tel. {customer.phone_hint}</p>
          <p className="text-ink/70 tabular-nums">Card {card.number}</p>
        </div>
        <span
          className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium ${viaPhone ? "bg-ink text-surface" : "bg-accent/20 text-ink"}`}
        >
          {viaPhone ? "Găsit după telefon" : "Card scanat"}
        </span>
      </div>

      <p className="mt-5 flex items-baseline gap-2 [@media(max-height:600px)]:mt-3" aria-label={threshold ? `${balance} din ${stamps(threshold)}` : stamps(balance)}>
        <span className="font-display text-5xl font-bold tracking-[-0.03em] tabular-nums">{balance}</span>
        <span className="text-lg text-ink/70">{threshold ? `din ${stamps(threshold)}` : stamps(balance).replace(/^\d+ /, "")}</span>
      </p>

      {threshold ? (
        <ol
          aria-hidden="true"
          className="mt-4 grid gap-2.5 sm:justify-center"
          style={{ gridTemplateColumns: `repeat(${Math.ceil(threshold / Math.ceil(threshold / 5))}, minmax(0, 3.25rem))` }}
        >
          {Array.from({ length: threshold }, (_, i) => {
            const on = i < filled;
            const fresh = on && i >= filled - justAwarded;
            return (
              <li
                key={i}
                className={`grid aspect-square place-items-center rounded-full border-2 ${
                  on ? "border-accent bg-accent text-ink" : "border-dashed border-ink/25 text-transparent"
                } ${fresh ? "stamp-press" : ""}`}
              >
                <CheckIcon width={20} height={20} strokeWidth={2.5} />
              </li>
            );
          })}
        </ol>
      ) : null}
      {extra > 0 && <p className="mt-3 text-sm text-ink/70">Încă {stamps(extra)} peste prag.</p>}
    </section>
  );
}
