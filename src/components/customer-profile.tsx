import Link from "next/link";
import { buttonClass, CustomerShell, groupClass, linkClass, titleClass } from "@/components/customer-shell";
import type { Consent, Customer } from "@/lib/customer";
import { signOutCustomer, updateMarketingConsent } from "@/lib/customer-actions";

const PURPOSES: Record<string, string> = {
  program_terms: "Termenii programului",
  privacy_notice: "Nota de informare privind datele",
  marketing: "Oferte și noutăți",
};
const METHODS: Record<string, string> = {
  web_form: "formularul de înscriere",
  customer_profile: "pagina de profil",
  customer_self_service: "contul tău",
};
const date = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Bucharest" });
const day = new Intl.DateTimeFormat("ro-RO", { dateStyle: "long", timeZone: "Europe/Bucharest" });

const sectionTitle = "px-1 font-display text-xl font-semibold tracking-[-0.01em]";
const row = "flex items-baseline justify-between gap-4 px-4 py-3.5";

/** The profile page body; the route loads the data. */
export function ProfileView({ customer, consents, error }: { customer: Customer; consents: Consent[]; error: boolean }) {
  // consents are newest first, so the first marketing row is the current choice; no row = never consented
  const marketing = consents.find((c) => c.purpose === "marketing")?.status === "granted";
  return (
    <CustomerShell nav="profile">
      <h1 className={titleClass}>Profil și confidențialitate</h1>

      <section aria-labelledby="data-title" className="flex flex-col gap-3">
        <h2 id="data-title" className={sectionTitle}>
          Datele tale
        </h2>
        <dl className={`${groupClass} divide-y divide-ink/[0.08]`}>
          <div className={row}>
            <dt className="text-ink/72">Nume</dt>
            <dd className="text-right font-medium">{customer.fullName}</dd>
          </div>
          <div className={row}>
            <dt className="text-ink/72">Telefon</dt>
            <dd className="text-right font-medium tabular-nums">{customer.phone}</dd>
          </div>
          <div className={row}>
            <dt className="text-ink/72">Email</dt>
            <dd className="min-w-0 text-right font-medium break-all">{customer.email ?? "—"}</dd>
          </div>
          <div className={row}>
            <dt className="text-ink/72">Membru din</dt>
            <dd className="text-right font-medium">{day.format(new Date(customer.createdAt))}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="marketing-title" className="flex flex-col gap-3">
        <h2 id="marketing-title" className={sectionTitle}>
          Oferte și noutăți
        </h2>
        <div className={`${groupClass} flex flex-col gap-4 p-4`}>
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-900">
              Nu am putut salva alegerea. Încearcă din nou.
            </p>
          )}
          <p className="leading-relaxed">
            {marketing
              ? "Primești din când în când vești de la Cannoleria Titulescu."
              : "Nu primești oferte și noutăți de la Cannoleria Titulescu."}{" "}
            <span className="text-ink/70">Alegerea nu schimbă nimic pe cardul tău.</span>
          </p>
          <form action={updateMarketingConsent}>
            <input type="hidden" name="marketing" value={marketing ? "off" : "on"} />
            <button
              type="submit"
              className={
                marketing
                  ? "inline-flex min-h-12 w-full items-center justify-center rounded-[14px] border border-ink/20 bg-surface px-4 font-medium transition-transform duration-150 ease-out active:scale-[0.98]"
                  : buttonClass
              }
            >
              {marketing ? "Nu mai vreau oferte și noutăți" : "Vreau să primesc oferte și noutăți"}
            </button>
          </form>
        </div>
      </section>

      <section aria-labelledby="history-title" className="flex flex-col gap-3">
        <h2 id="history-title" className={sectionTitle}>
          Ce ai acceptat și când
        </h2>
        <ul className={`${groupClass} divide-y divide-ink/[0.08]`}>
          {consents.map((c) => (
            <li key={`${c.purpose}-${c.created_at}`} className="flex flex-col gap-0.5 px-4 py-3.5">
              <span className="font-medium">
                {PURPOSES[c.purpose] ?? c.purpose}: {c.status === "granted" ? "acceptat" : "retras"}
              </span>
              <span className="text-sm text-ink/72">
                {date.format(new Date(c.created_at))}, prin {METHODS[c.collection_method] ?? c.collection_method}, versiunea {c.text_version}
              </span>
            </li>
          ))}
        </ul>
        <p className="px-1 text-sm">
          <Link href="/termeni" className={linkClass}>
            Termenii programului
          </Link>
          <span className="mx-2 text-ink/40">·</span>
          <Link href="/confidentialitate" className={linkClass}>
            Nota de informare
          </Link>
        </p>
      </section>

      <section aria-labelledby="rights-title" className="flex flex-col gap-3">
        <h2 id="rights-title" className={sectionTitle}>
          Drepturile tale
        </h2>
        <p className="px-1 leading-relaxed">
          Pentru o copie a datelor, corectarea sau ștergerea lor, scrie-ne la{" "}
          <strong>[DE COMPLETAT: adresa de contact pentru date personale]</strong>.
        </p>
      </section>

      <form action={signOutCustomer} className="text-center">
        <button type="submit" className="min-h-11 rounded-full px-4 font-medium text-ink/75 hover:bg-ink/5">
          Ieși din cont
        </button>
      </form>
    </CustomerShell>
  );
}
