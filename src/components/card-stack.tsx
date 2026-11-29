"use client";

import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";

export type StackCard = {
  id: string;
  tone: "dark" | "light";
  /** Shown on the collapsed strip: the card's name and one line of status. */
  title: string;
  hint: string;
  icon: ReactNode;
  body: ReactNode;
};

/**
 * The customer's cards as a Wallet-style stack: one card open in front, the others tucked
 * below as strips. Tapping a strip raises that card to the front with a view transition
 * (instant where the browser has none or the user asked for reduced motion).
 */
export function CardStack({ cards }: { cards: StackCard[] }) {
  const [frontId, setFrontId] = useState(cards[0]?.id);
  const top = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLElement>(null);
  const front = cards.find((c) => c.id === frontId) ?? cards[0];
  const rest = cards.filter((c) => c.id !== front.id);

  const raise = (id: string) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // the strip the user pressed unmounts, so focus moves to the card it raised
    const apply = () => {
      flushSync(() => setFrontId(id));
      frontRef.current?.focus({ preventScroll: true });
    };
    if (!reduce && typeof document.startViewTransition === "function") document.startViewTransition(apply);
    else apply();
    top.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <div ref={top} className="flex scroll-mt-4 flex-col">
      <section
        ref={frontRef}
        tabIndex={-1}
        aria-label={front.title}
        style={{ viewTransitionName: `card-${front.id}` }}
        className={`relative z-30 rounded-[28px] outline-offset-4 ${
          front.tone === "dark"
            ? "bg-ink text-surface shadow-[0_24px_44px_-24px_rgb(45_45_45/0.7),0_2px_6px_rgb(45_45_45/0.18)]"
            : "border border-ink/12 bg-surface shadow-[0_24px_44px_-28px_rgb(45_45_45/0.45),0_1px_3px_rgb(45_45_45/0.08)]"
        }`}
      >
        {front.body}
      </section>
      {rest.map((card, i) => (
        <button
          key={card.id}
          type="button"
          onClick={() => raise(card.id)}
          aria-label={`${card.title}: ${card.hint}`}
          style={{ viewTransitionName: `card-${card.id}`, zIndex: 20 - i, marginInline: `${(i + 1) * 6}px` }}
          className={`relative -mt-6 flex min-h-[5.25rem] items-center gap-3.5 rounded-[24px] px-5 pt-9 pb-4 text-left shadow-[0_8px_18px_-14px_rgb(45_45_45/0.5)] transition-transform duration-150 ease-out active:scale-[0.985] ${
            card.tone === "dark" ? "bg-ink text-surface" : "border border-ink/12 bg-surface text-ink"
          }`}
        >
          <span
            className={`grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl ${
              card.tone === "dark" ? "bg-surface/10" : "border border-dashed border-ink/25 bg-ink/[0.03]"
            }`}
            aria-hidden="true"
          >
            {card.icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-display text-[1.0625rem] leading-tight font-semibold tracking-[-0.01em] min-[360px]:text-[1.1875rem]">
              {card.title}
            </span>
            <span className={`block text-sm leading-snug ${card.tone === "dark" ? "text-surface/72" : "text-ink/72"}`}>{card.hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
