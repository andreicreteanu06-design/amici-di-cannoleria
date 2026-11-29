import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CustomerShell, leadClass, linkClass, titleClass } from "@/components/customer-shell";
import { PhoneFlow } from "@/components/phone-flow";

export const metadata: Metadata = { title: "Înscriere · Amici di Cannoleria" };

export default function RegisterPage({ searchParams }: PageProps<"/inscriere">) {
  return (
    <CustomerShell>
      <div className="flex flex-col gap-3">
        <h1 className={titleClass}>Cardul tău pentru Cannoleria Titulescu</h1>
        <p className={leadClass}>
          Strângi ștampile la fiecare vizită, iar la casă personalul îți vede numele. Îți trebuie doar numele și numărul de mobil.
        </p>
        <p className="inline-flex items-center gap-1.5 self-start rounded-full bg-ink/[0.06] px-3 py-1.5 text-sm font-medium">
          <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
            <circle cx="12" cy="10" r="2.25" />
          </svg>
          Valabil doar la Cannoleria Titulescu
        </p>
      </div>
      <Suspense fallback={null}>
        <NotRegisteredNotice searchParams={searchParams} />
      </Suspense>
      <PhoneFlow mode="register" />
      <p className="text-center">
        Ai deja cardul?{" "}
        <Link href="/card/intrare" className={linkClass}>
          Intră în cont
        </Link>
      </p>
    </CustomerShell>
  );
}

async function NotRegisteredNotice({ searchParams }: { searchParams: PageProps<"/inscriere">["searchParams"] }) {
  const { neinscris } = await searchParams;
  if (!neinscris) return null;
  return (
    <p role="status" className="rounded-2xl bg-accent/15 p-4">
      Nu am găsit un card pentru acest număr. Te poți înscrie mai jos, durează un minut.
    </p>
  );
}
