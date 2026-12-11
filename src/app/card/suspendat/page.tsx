import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomerLoading } from "@/components/customer-shell";
import { SuspendedView } from "@/components/customer-suspended";
import { requireSuspendedCustomer } from "@/lib/customer";

export const metadata: Metadata = { title: "Card suspendat · Amici di Cannoleria" };

/**
 * Where a blocked customer lands. Says nothing about the reason; staff explain it in person.
 * The customer can still withdraw marketing consent here; nothing else from the card is shown.
 */
export default function SuspendedPage({ searchParams }: PageProps<"/card/suspendat">) {
  return (
    <Suspense fallback={<CustomerLoading />}>
      <Suspended searchParams={searchParams} />
    </Suspense>
  );
}

async function Suspended({ searchParams }: { searchParams: PageProps<"/card/suspendat">["searchParams"] }) {
  const [{ marketing }, { eroare }] = await Promise.all([requireSuspendedCustomer(), searchParams]);
  return <SuspendedView marketing={marketing} error={Boolean(eroare)} />;
}
