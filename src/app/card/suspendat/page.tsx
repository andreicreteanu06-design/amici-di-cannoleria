import type { Metadata } from "next";
import { CustomerShell, leadClass, titleClass } from "@/components/customer-shell";
import { signOutCustomer } from "@/lib/customer-actions";

export const metadata: Metadata = { title: "Card suspendat · Amici di Cannoleria" };

/** Where a blocked customer lands. Says nothing about the reason; staff explain it in person. */
export default function SuspendedPage() {
  return (
    <CustomerShell>
      <div className="flex flex-col gap-3">
        <h1 className={titleClass}>Cardul tău este suspendat</h1>
        <p className={leadClass}>
          Momentan nu poți primi ștampile sau recompense. Ștampilele tale rămân păstrate. Vorbește cu personalul Cannoleria Titulescu la următoarea vizită.
        </p>
      </div>
      <form action={signOutCustomer}>
        <button type="submit" className="min-h-11 rounded-full px-4 font-medium text-ink/75 hover:bg-ink/5">
          Ieși din cont
        </button>
      </form>
    </CustomerShell>
  );
}
