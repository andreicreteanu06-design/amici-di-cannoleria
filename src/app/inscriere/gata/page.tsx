import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomerLoading } from "@/components/customer-shell";
import { WelcomeView } from "@/components/customer-welcome";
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
  return <WelcomeView fullName={customer.fullName} emailSaved={email !== "0"} />;
}
