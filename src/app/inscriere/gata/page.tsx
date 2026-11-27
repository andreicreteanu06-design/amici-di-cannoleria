import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { buttonClass, CustomerLoading, CustomerShell } from "@/components/customer-shell";
import { requireCustomer } from "@/lib/customer";

export const metadata: Metadata = { title: "Bine ai venit · Amici di Cannoleria" };

export default function RegistrationDonePage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  return (
    <Suspense fallback={<CustomerLoading />}>
      <Done searchParams={searchParams} />
    </Suspense>
  );
}

async function Done({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const [customer, { email }] = await Promise.all([requireCustomer(), searchParams]);
  return (
    <CustomerShell>
      <div role="status" className="flex flex-col gap-3 text-center">
        <h1 className="text-2xl font-semibold">Bine ai venit, {customer.fullName.split(" ")[0]}!</h1>
        <p>Numărul tău a fost confirmat și cardul tău Amici di Cannoleria este gata.</p>
        <p className="opacity-80">Arată codul QR de pe card la casă, la fiecare vizită.</p>
        {email === "0" && <p className="text-sm opacity-80">Adresa de email nu a fost salvată. Cardul funcționează și fără ea.</p>}
      </div>
      <Link href="/card" className={`${buttonClass} text-center`}>
        Vezi cardul meu
      </Link>
    </CustomerShell>
  );
}
