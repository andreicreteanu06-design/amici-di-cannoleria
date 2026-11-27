import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { buttonClass, CustomerLoading, CustomerShell, linkClass, panelClass } from "@/components/customer-shell";
import { getConsents } from "@/lib/customer";
import { signOutCustomer, updateMarketingConsent } from "@/lib/customer-actions";

export const metadata: Metadata = { title: "Profil și confidențialitate · Amici di Cannoleria" };

const PURPOSES: Record<string, string> = {
  program_terms: "Termenii programului",
  privacy_notice: "Nota de informare privind datele",
  marketing: "Oferte și noutăți (marketing)",
};
const METHODS: Record<string, string> = { web_form: "formularul de înscriere", customer_profile: "pagina de profil" };
const date = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Bucharest" });

export default function ProfilePage({ searchParams }: PageProps<"/card/profil">) {
  return (
    <Suspense fallback={<CustomerLoading />}>
      <Profile searchParams={searchParams} />
    </Suspense>
  );
}

async function Profile({ searchParams }: { searchParams: PageProps<"/card/profil">["searchParams"] }) {
  const [{ customer, consents }, { eroare }] = await Promise.all([getConsents(), searchParams]);
  // consents are newest first, so the first marketing row is the current choice; no row = never consented
  const marketing = consents.find((c) => c.purpose === "marketing")?.status === "granted";

  return (
    <CustomerShell nav>
      <h1 className="text-2xl font-semibold">Profil și confidențialitate</h1>

      <section aria-labelledby="data-title" className={`${panelClass} flex flex-col gap-2`}>
        <h2 id="data-title" className="font-semibold">
          Datele tale
        </h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="opacity-75">Nume</dt>
          <dd>{customer.fullName}</dd>
          <dt className="opacity-75">Telefon</dt>
          <dd>{customer.phone}</dd>
          <dt className="opacity-75">Email</dt>
          <dd>{customer.email ?? "—"}</dd>
          <dt className="opacity-75">Membru din</dt>
          <dd>{date.format(new Date(customer.createdAt))}</dd>
        </dl>
      </section>

      <section aria-labelledby="marketing-title" className={`${panelClass} flex flex-col gap-3`}>
        <h2 id="marketing-title" className="font-semibold">
          Oferte și noutăți
        </h2>
        {eroare && (
          <p role="alert" className="text-red-700">
            Nu am putut salva alegerea. Încearcă din nou.
          </p>
        )}
        <p>
          {marketing
            ? "Ai acceptat să primești oferte și noutăți de la Cannoleria."
            : "Nu primești oferte și noutăți de la Cannoleria."}{" "}
          Alegerea nu influențează cardul tău de fidelitate.
        </p>
        <form action={updateMarketingConsent}>
          <input type="hidden" name="marketing" value={marketing ? "off" : "on"} />
          <button type="submit" className={buttonClass}>
            {marketing ? "Retrage acordul pentru marketing" : "Vreau să primesc oferte și noutăți"}
          </button>
        </form>
      </section>

      <section aria-labelledby="history-title" className={`${panelClass} flex flex-col gap-3`}>
        <h2 id="history-title" className="font-semibold">
          Istoricul acordurilor
        </h2>
        <ul className="flex flex-col gap-2 text-sm">
          {consents.map((c) => (
            <li key={`${c.purpose}-${c.created_at}`}>
              <span className="font-medium">{PURPOSES[c.purpose] ?? c.purpose}</span>: {c.status === "granted" ? "acceptat" : "retras"} pe{" "}
              {date.format(new Date(c.created_at))}, prin {METHODS[c.collection_method] ?? c.collection_method} (versiunea {c.text_version})
            </li>
          ))}
        </ul>
        <p className="text-sm">
          <Link href="/termeni" className={linkClass}>
            Termenii programului
          </Link>{" "}
          ·{" "}
          <Link href="/confidentialitate" className={linkClass}>
            Nota de informare
          </Link>
        </p>
      </section>

      <section aria-labelledby="rights-title" className={`${panelClass} flex flex-col gap-2`}>
        <h2 id="rights-title" className="font-semibold">
          Drepturile tale
        </h2>
        <p className="text-sm">
          Pentru o copie a datelor, corectarea sau ștergerea lor, scrie-ne la{" "}
          <strong>[DE COMPLETAT: adresa de contact pentru date personale]</strong>.
        </p>
      </section>

      <form action={signOutCustomer} className="text-center">
        <button type="submit" className={linkClass}>
          Ieși din cont
        </button>
      </form>
    </CustomerShell>
  );
}
