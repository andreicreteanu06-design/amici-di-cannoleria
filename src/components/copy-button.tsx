"use client";

import { useState } from "react";

/** Copies text to the clipboard and says so. The clipboard needs HTTPS; without it the button explains. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard
          ?.writeText(text)
          .then(() => setState("copied"))
          .catch(() => setState("failed")) ?? setState("failed")
      }
      className="min-h-11 rounded-[14px] border border-ink/20 px-4 font-medium hover:bg-ink/5 active:scale-[0.98]"
    >
      <span aria-live="polite">{state === "copied" ? "Copiat" : state === "failed" ? "Copierea nu a mers; citește codul" : label}</span>
    </button>
  );
}
