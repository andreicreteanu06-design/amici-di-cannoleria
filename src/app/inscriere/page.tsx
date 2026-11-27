import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CustomerShell, linkClass } from "@/components/customer-shell";
import { PhoneFlow } from "@/components/phone-flow";

export const metadata: Metadata = { title: "Înscriere · Amici di Cannoleria" };

export default function RegisterPage({ searchParams }: PageProps<"/inscriere">) {
  return (
    <CustomerShell>
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Înscrie-te în Amici di Cannoleria</h1>
        <p className="opacity-80">Durează un minut. Ai nevoie doar de nume și de numărul de mobil.</p>
      </div>
      <Suspense fallback={null}>
        <NotRegisteredNotice searchParams={searchParams} />
      </Suspense>
      <PhoneFlow mode="register" />
      <p className="text-center text-sm">
        Ai deja card?{" "}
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
    <p role="status" className="rounded-lg bg-accent/10 p-3">
      Nu am găsit un card pentru acest număr. Completează înscrierea mai jos.
    </p>
  );
}
