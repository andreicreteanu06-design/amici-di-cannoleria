"use client";

import { useActionState } from "react";
import { signIn } from "@/lib/auth-actions";

const field = "w-full rounded-md border border-ink/30 px-3 py-2 text-base";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, undefined);
  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1">
        Email
        <input name="email" type="email" autoComplete="username" required className={field} />
      </label>
      <label className="flex flex-col gap-1">
        Parolă
        <input name="password" type="password" autoComplete="current-password" required className={field} />
      </label>
      {state?.error && (
        <p role="alert" className="text-red-700">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="rounded-md bg-ink px-4 py-2 text-surface disabled:opacity-60">
        {pending ? "Se verifică…" : "Intră în cont"}
      </button>
    </form>
  );
}
