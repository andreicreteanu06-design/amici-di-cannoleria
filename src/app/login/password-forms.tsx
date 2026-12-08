"use client";

import { useActionState } from "react";
import { buttonClass, fieldClass } from "@/components/customer-shell";
import { requestPasswordReset, setNewPassword } from "@/lib/password-actions";

export function ResetRequestForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, null);
  if (state) {
    return (
      <p role="status" className="rounded-2xl bg-accent/15 p-4">
        {state.message}
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-5">
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Emailul contului</span>
        <input name="email" type="email" autoComplete="username" required className={fieldClass} />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Se trimite…" : "Trimite linkul"}
      </button>
    </form>
  );
}

export function NewPasswordForm() {
  const [state, action, pending] = useActionState(setNewPassword, null);
  return (
    <form action={action} className="flex flex-col gap-5">
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Parola nouă</span>
        <span id="password-hint" className="text-sm text-ink/72">
          Între 10 și 72 de caractere.
        </span>
        <input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required aria-describedby="password-hint" className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Repetă parola</span>
        <input name="confirm" type="password" autoComplete="new-password" required className={fieldClass} />
      </label>
      {state?.error && (
        <p role="alert" className="rounded-2xl bg-red-50 p-4 text-red-900">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Se salvează…" : "Salvează parola"}
      </button>
    </form>
  );
}
