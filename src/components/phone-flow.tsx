"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { buttonClass, linkClass } from "@/components/customer-shell";
import { phoneStep, type PhoneFlowState } from "@/lib/customer-actions";

const input =
  "min-h-[3.25rem] w-full rounded-[14px] border border-ink/20 bg-surface px-4 text-[1.0625rem] transition-[border-color,box-shadow] duration-150 placeholder:text-ink/40 hover:border-ink/35 aria-[invalid=true]:border-red-700";

function Field(props: {
  name: string;
  label: string;
  error?: string;
  hint?: string;
  type?: string;
  autoComplete?: string;
  inputMode?: "tel" | "email" | "numeric" | "text";
  defaultValue?: string;
  required?: boolean;
}) {
  const describedBy = [props.hint && `${props.name}-hint`, props.error && `${props.name}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={props.name} className="font-medium">
        {props.label}
      </label>
      {props.hint && (
        <p id={`${props.name}-hint`} className="text-sm text-ink/72">
          {props.hint}
        </p>
      )}
      <input
        id={props.name}
        name={props.name}
        type={props.type ?? "text"}
        autoComplete={props.autoComplete}
        inputMode={props.inputMode}
        defaultValue={props.defaultValue}
        required={props.required}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy}
        className={input}
      />
      {props.error && (
        <p id={`${props.name}-error`} className="text-sm text-red-700">
          {props.error}
        </p>
      )}
    </div>
  );
}

/** Phone OTP flow: registration (name, phone, email, consents) or sign-in (phone only), then the SMS code. */
export function PhoneFlow({ mode }: { mode: "register" | "login" }) {
  const [state, action, pending] = useActionState<PhoneFlowState, FormData>(phoneStep, { step: "details", mode, values: {}, errors: {} });
  const [editing, setEditing] = useState(false);
  const { values, errors } = state;

  if (state.step === "code" && !editing) {
    return (
      <form action={action} className="flex flex-col gap-4" aria-busy={pending}>
        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="phone" value={values.phone} />
        {mode === "register" && (
          <>
            <input type="hidden" name="full_name" value={values.full_name} />
            <input type="hidden" name="email" value={values.email} />
            <input type="hidden" name="terms" value="on" />
            {values.marketing && <input type="hidden" name="marketing" value="on" />}
          </>
        )}
        <h2 className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.015em]">Introdu codul din SMS</h2>
        {state.notice && (
          <p role="status" className="rounded-2xl bg-accent/15 p-4">
            {state.notice} <span className="whitespace-nowrap font-medium">{values.phone}</span>
          </p>
        )}
        <Field
          name="code"
          label="Codul din SMS"
          autoComplete="one-time-code"
          inputMode="numeric"
          error={errors.code}
          required
        />
        <button type="submit" name="intent" value="verify" disabled={pending} className={buttonClass}>
          {pending ? "Se verifică…" : "Confirmă codul"}
        </button>
        <div className="flex flex-wrap justify-between gap-3">
          <button type="submit" name="intent" value="send" disabled={pending} formNoValidate className={linkClass}>
            Retrimite codul
          </button>
          <button type="button" onClick={() => setEditing(true)} className={linkClass}>
            Schimbă numărul
          </button>
        </div>
      </form>
    );
  }

  return (
    <form
      key={JSON.stringify(values)}
      action={action}
      onSubmit={() => setEditing(false)}
      className="flex flex-col gap-5"
      aria-busy={pending}
      noValidate
    >
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="intent" value="send" />
      {errors.form && (
        <p role="alert" className="rounded-2xl bg-red-50 p-4 text-red-900">
          {errors.form}
        </p>
      )}
      {mode === "register" && (
        <Field name="full_name" label="Nume" autoComplete="name" defaultValue={values.full_name} error={errors.full_name} required />
      )}
      <Field
        name="phone"
        label="Număr de mobil"
        hint="Îți trimitem un cod prin SMS ca să confirmăm că numărul este al tău."
        type="tel"
        autoComplete="tel"
        inputMode="tel"
        defaultValue={values.phone}
        error={errors.phone}
        required
      />
      {mode === "register" && (
        <>
          <Field
            name="email"
            label="Email (opțional)"
            type="email"
            autoComplete="email"
            inputMode="email"
            defaultValue={values.email}
            error={errors.email}
          />
          <div className="flex flex-col gap-1.5">
            <label className="flex items-start gap-3 leading-snug">
              <input
                type="checkbox"
                name="terms"
                defaultChecked={values.terms}
                aria-invalid={errors.terms ? true : undefined}
                aria-describedby={errors.terms ? "terms-error" : undefined}
                className="mt-0.5 size-[1.375rem] shrink-0 accent-ink"
              />
              <span>
                Accept{" "}
                <Link href="/termeni" target="_blank" className={linkClass}>
                  termenii programului
                </Link>{" "}
                și am citit{" "}
                <Link href="/confidentialitate" target="_blank" className={linkClass}>
                  nota de informare privind datele personale
                </Link>
                .
              </span>
            </label>
            {errors.terms && (
              <p id="terms-error" className="text-sm text-red-700">
                {errors.terms}
              </p>
            )}
          </div>
          <label className="flex items-start gap-3 leading-snug">
            <input type="checkbox" name="marketing" defaultChecked={values.marketing} className="mt-0.5 size-[1.375rem] shrink-0 accent-ink" />
            <span>
              Vreau să primesc din când în când vești de la Cannoleria Titulescu.{" "}
              <span className="text-ink/72">Opțional, poți renunța oricând din profil.</span>
            </span>
          </label>
        </>
      )}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Se trimite…" : "Primește codul prin SMS"}
      </button>
    </form>
  );
}
