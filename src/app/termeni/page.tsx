import type { Metadata } from "next";
import { CustomerShell, titleClass } from "@/components/customer-shell";
import { CONSENT_VERSIONS } from "@/lib/registration";

export const metadata: Metadata = { title: "Termenii programului · Amici di Cannoleria" };

/** PLACEHOLDER. The owner / legal advisor must write and approve this text before launch. */
export default function TermsPage() {
  return (
    <CustomerShell>
      <h1 className={titleClass}>Termenii programului Amici di Cannoleria</h1>
      <p className="-mt-4 text-sm text-ink/72">Versiunea {CONSENT_VERSIONS.program_terms}</p>
      <div role="note" className="rounded-2xl border-2 border-dashed border-red-700 p-5">
        <p className="font-semibold">[TEXT DE COMPLETAT ȘI APROBAT DE PROPRIETAR / CONSULTANT JURIDIC]</p>
        <p className="mt-2 text-sm">
          Textul final trebuie să descrie cel puțin: cine organizează programul, cum se acordă și se folosesc ștampilele,
          recompensele și valabilitatea lor, cum se pot schimba regulile și cum se încheie participarea.
        </p>
        <p className="mt-2 text-sm">
          Reguli aprobate de inclus (docs/DATABASE.md, „Expiry and reversals”): ștampilele expiră doar după zile cu programul activ, fără
          vizită; cât programul e în pauză nu expiră nimic, iar un sold expirat înainte de pauză rămâne expirat; o perioadă de expirare
          schimbată în pauză se aplică de la repornire; o zi înseamnă 24 de ore de la vizită; o operație greșită anulată după expirarea
          soldului nu mai schimbă soldul.
        </p>
      </div>
    </CustomerShell>
  );
}
