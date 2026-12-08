import type { Metadata } from "next";
import { CustomerShell, titleClass } from "@/components/customer-shell";
import { CONSENT_VERSIONS } from "@/lib/registration";

export const metadata: Metadata = { title: "Nota de informare · Amici di Cannoleria" };

/** PLACEHOLDER. The owner / legal advisor must write and approve this text before launch (see docs/GDPR.md). */
export default function PrivacyPage() {
  return (
    <CustomerShell>
      <h1 className={titleClass}>Nota de informare privind datele personale</h1>
      <p className="-mt-4 text-sm text-ink/72">Versiunea {CONSENT_VERSIONS.privacy_notice}</p>
      <div role="note" className="rounded-2xl border-2 border-dashed border-red-700 p-5">
        <p className="font-semibold">[TEXT DE COMPLETAT ȘI APROBAT DE PROPRIETAR / CONSULTANT JURIDIC]</p>
        <p className="mt-2 text-sm">
          Datele folosite de aplicație sunt: nume, număr de mobil, email (opțional), istoricul ștampilelor și al recompenselor și
          istoricul acordurilor. Textul final trebuie să precizeze operatorul, scopurile și temeiurile legale, durata păstrării,
          destinatarii (de exemplu furnizorii de găzduire și de SMS) și cum își exercită clientul drepturile.
        </p>
      </div>
    </CustomerShell>
  );
}
