"use client";

import Link from "next/link";
import { type FormEvent, useState, useTransition } from "react";
import { buttonClass, linkClass } from "@/components/customer-shell";
import { finishPhoneSignIn } from "@/lib/customer-actions";
import { BAD_CODE, CODE_SENT, cleanCode, type OtpStep, SEND_FAILED, sendCode, verifyCode } from "@/lib/phone-otp";
import { normalizePhone, parseRegistration, type RegistrationErrors } from "@/lib/registration";
import { createClient } from "@/lib/supabase/client";

type Values = { full_name?: string; phone?: string; email?: string; marketing?: boolean; terms?: boolean };
type Errors = RegistrationErrors & { code?: string; form?: string };

const text = (data: FormData, key: string) => {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
};

/** Runs an auth step; a missing Supabase configuration or a network failure counts as a failed step. */
async function attempt(step: () => Promise<OtpStep>, failure: string): Promise<OtpStep> {
  try {
    return await step();
  } catch {
    return { ok: false, message: failure };
  }
}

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

/**
 * Phone OTP flow: registration (name, phone, email, consents) or sign-in (phone only), then the SMS code.
 * The code is sent and checked from the browser (lib/phone-otp.ts); the server only registers the
 * verified customer or opens their card (finishPhoneSignIn), validating everything again.
 */
export function PhoneFlow({ mode }: { mode: "register" | "login" }) {
  const [step, setStep] = useState<"details" | "code">("details");
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<string>();
  const [pending, start] = useTransition();

  const requestCode = (phone: string, captchaToken?: string) =>
    start(async () => {
      const sent = await attempt(() => sendCode(createClient().auth, phone, captchaToken), SEND_FAILED);
      if (!sent.ok) {
        setStep("details");
        setErrors({ form: sent.message });
        return;
      }
      setErrors({});
      setNotice(CODE_SENT);
      setStep("code");
    });

  function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next: Values = {
      full_name: text(data, "full_name"),
      phone: text(data, "phone"),
      email: text(data, "email"),
      marketing: text(data, "marketing") === "on",
      terms: text(data, "terms") === "on",
    };
    setValues(next);
    // Checked here so no SMS is sent for an invalid form; the server checks everything again.
    let phone: string | null;
    if (mode === "register") {
      const parsed = parseRegistration(data);
      if (!parsed.ok) return setErrors(parsed.errors);
      phone = parsed.data.phone;
    } else {
      phone = normalizePhone(next.phone ?? "");
      if (!phone) return setErrors({ phone: "Introdu un număr de mobil valid, de exemplu 0722 123 456." });
    }
    setValues({ ...next, phone });
    requestCode(phone, text(data, "cf-turnstile-response") || text(data, "h-captcha-response") || undefined);
  }

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = cleanCode(text(new FormData(event.currentTarget), "code"));
    if (!code || !values.phone) return setErrors({ code: BAD_CODE });
    const phone = values.phone;
    start(async () => {
      const verified = await attempt(
        () => verifyCode(createClient().auth, phone, code),
        "Codul nu a putut fi verificat acum. Încearcă din nou.",
      );
      if (!verified.ok) return setErrors({ code: verified.message });
      const finish = new FormData();
      finish.set("mode", mode);
      finish.set("phone", phone);
      if (mode === "register") {
        finish.set("full_name", values.full_name ?? "");
        finish.set("email", values.email ?? "");
        finish.set("terms", "on");
        if (values.marketing) finish.set("marketing", "on");
      }
      const failure = await finishPhoneSignIn(finish); // redirects on success
      if (failure?.form) {
        setStep("details");
        setErrors({ form: failure.form });
      }
    });
  }

  if (step === "code") {
    return (
      <form onSubmit={submitCode} className="flex flex-col gap-4" aria-busy={pending} noValidate>
        <h2 className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.015em]">Introdu codul din SMS</h2>
        {notice && (
          <p role="status" className="rounded-2xl bg-accent/15 p-4">
            {notice} <span className="whitespace-nowrap font-medium">{values.phone}</span>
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
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Se verifică…" : "Confirmă codul"}
        </button>
        <div className="flex flex-wrap justify-between gap-3">
          <button type="button" disabled={pending} onClick={() => values.phone && requestCode(values.phone)} className={linkClass}>
            Retrimite codul
          </button>
          <button type="button" onClick={() => (setErrors({}), setStep("details"))} className={linkClass}>
            Schimbă numărul
          </button>
        </div>
      </form>
    );
  }

  return (
    <form
      key={JSON.stringify(values)}
      onSubmit={submitDetails}
      className="flex flex-col gap-5"
      aria-busy={pending}
      noValidate
    >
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
