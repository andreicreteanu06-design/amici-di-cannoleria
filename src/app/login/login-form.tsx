"use client";

import { useActionState } from "react";
import { buttonClass, fieldClass } from "@/components/customer-shell";
import { signIn } from "@/lib/auth-actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, undefined);
  return (
    <form action={action} className="flex flex-col gap-5">
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Email</span>
        <input name="email" type="email" autoComplete="username" required className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Parolă</span>
        <input name="password" type="password" autoComplete="current-password" required className={fieldClass} />
      </label>
      {state?.error && (
        <p role="alert" className="rounded-2xl bg-red-50 p-4 text-red-900">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Se verifică…" : "Intră în cont"}
      </button>
    </form>
  );
}
