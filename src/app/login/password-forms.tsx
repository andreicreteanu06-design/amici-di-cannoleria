"use client";

import { useActionState } from "react";
import { requestPasswordReset, setNewPassword } from "@/lib/password-actions";

// Same look as login-form.tsx.
const field = "w-full rounded-md border border-ink/30 px-3 py-2 text-base";
const button = "rounded-md bg-ink px-4 py-2 text-surface disabled:opacity-60";

export function ResetRequestForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, null);
  if (state) {
    return (
      <p role="status" className="w-full max-w-sm rounded-md bg-accent/15 p-4">
        {state.message}
      </p>
    );
  }
  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1">
        Emailul contului
        <input name="email" type="email" autoComplete="username" required className={field} />
      </label>
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Se trimite…" : "Trimite linkul"}
      </button>
    </form>
  );
}

export function NewPasswordForm() {
  const [state, action, pending] = useActionState(setNewPassword, null);
  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1">
        Parola nouă
        <input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required aria-describedby="password-hint" className={field} />
        <span id="password-hint" className="text-sm text-ink/72">
          Între 10 și 72 de caractere.
        </span>
      </label>
      <label className="flex flex-col gap-1">
        Repetă parola
        <input name="confirm" type="password" autoComplete="new-password" required className={field} />
      </label>
      {state?.error && (
        <p role="alert" className="text-red-700">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Se salvează…" : "Salvează parola"}
      </button>
    </form>
  );
}
