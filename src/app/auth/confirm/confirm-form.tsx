"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass } from "@/components/customer-shell";
import { confirmRecovery } from "@/lib/password-actions";
import { recoveryTokenFromHash } from "@/lib/password-view";

/**
 * The token stays in the address fragment (never sent on GET). As soon as the page runs, it is read once and
 * removed from the address bar and the history; Continue then sends it in the POST body.
 */
export function ConfirmRecoveryForm() {
  const token = useRef<string | null>(null);
  useEffect(() => {
    token.current ??= recoveryTokenFromHash(window.location.hash);
    if (window.location.hash) history.replaceState(null, "", window.location.pathname);
  }, []);

  return (
    <form
      className="flex flex-col gap-5"
      action={async (form) => {
        if (token.current) {
          form.set("token_hash", token.current);
          form.set("type", "recovery");
        }
        await confirmRecovery(form);
      }}
    >
      <ContinueButton />
    </form>
  );
}

function ContinueButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass}>
      {pending ? "Se verifică linkul…" : "Continuă"}
    </button>
  );
}
