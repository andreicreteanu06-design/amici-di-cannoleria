import { z } from "zod";

/**
 * Versions of the texts the customer agrees to. Stored with every consent row.
 * DRAFT: the texts are placeholders until the owner / legal advisor approves them
 * (see /termeni, /confidentialitate). Change the version whenever a text changes.
 */
export const CONSENT_VERSIONS = {
  program_terms: "draft-2026-11",
  privacy_notice: "draft-2026-11",
  marketing: "draft-2026-11",
} as const;

/**
 * Normalizes a phone number to E.164 (+40722123456), or returns null.
 * Romanian numbers must be mobile (07...), since the code is sent by SMS.
 * Other countries are accepted in international form (+39..., 0039...).
 */
export function normalizePhone(input: string): string | null {
  let s = input.trim().replace(/[\s\-.()]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  else if (/^0\d{9}$/.test(s)) s = `+40${s.slice(1)}`;
  else if (/^40\d{9}$/.test(s)) s = `+${s}`;

  if (s.startsWith("+40")) return /^\+407\d{8}$/.test(s) ? s : null;
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}

export type Registration = { fullName: string; phone: string; email: string | null; marketing: boolean };
export type RegistrationErrors = Partial<Record<"full_name" | "phone" | "email" | "terms", string>>;

const PHONE_ERROR = "Introdu un număr de mobil valid, de exemplu 0722 123 456.";

const RegistrationSchema = z.object({
  full_name: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, "Scrie-ți numele.").max(100, "Numele poate avea cel mult 100 de caractere.")),
  phone: z.string().transform((v, ctx) => normalizePhone(v) ?? (ctx.addIssue({ code: "custom", message: PHONE_ERROR }), z.NEVER)),
  email: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .pipe(z.union([z.literal(""), z.email("Adresa de email nu pare corectă.").max(254)]))
    .transform((v) => v || null),
  terms: z.literal("on", "Pentru a te înscrie trebuie să accepți termenii programului și nota de informare."),
  marketing: z.literal("on").optional(),
});

const text = (data: FormData, key: string) => {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
};

/** Validates the registration form. Only the listed fields are read; anything else from the browser is ignored. */
export function parseRegistration(data: FormData): { ok: true; data: Registration } | { ok: false; errors: RegistrationErrors } {
  const result = RegistrationSchema.safeParse({
    full_name: text(data, "full_name"),
    phone: text(data, "phone"),
    email: text(data, "email"),
    terms: text(data, "terms") || undefined,
    marketing: text(data, "marketing") || undefined,
  });
  if (!result.success) {
    const errors: RegistrationErrors = {};
    for (const issue of result.error.issues) {
      const key = issue.path[0] as keyof RegistrationErrors;
      errors[key] ??= key === "terms" ? "Pentru a te înscrie trebuie să accepți termenii programului și nota de informare." : issue.message;
    }
    return { ok: false, errors };
  }
  const { full_name, phone, email, marketing } = result.data;
  return { ok: true, data: { fullName: full_name, phone, email, marketing: marketing === "on" } };
}
