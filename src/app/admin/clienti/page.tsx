import { AdminLoading } from "@/components/admin/ui";
import type { Metadata } from "next";
import { Suspense } from "react";
import { CUSTOMER_STATUSES, CustomerListView } from "@/components/admin/views";
import { CUSTOMER_PAGE, getCustomers } from "@/lib/admin";
import { requireEmployee } from "@/lib/auth";

export const metadata: Metadata = { title: "Clienți · Panou proprietar" };

export default function CustomersPage({ searchParams }: PageProps<"/admin/clienti">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Customers searchParams={searchParams} />
    </Suspense>
  );
}

async function Customers({ searchParams }: { searchParams: PageProps<"/admin/clienti">["searchParams"] }) {
  await requireEmployee(["admin"]);
  const sp = await searchParams;
  const q = (typeof sp.q === "string" ? sp.q : "").slice(0, 100);
  const status = typeof sp.stare === "string" && CUSTOMER_STATUSES.includes(sp.stare) ? sp.stare : null;
  const page = Math.max(1, Math.floor(Number(typeof sp.pagina === "string" ? sp.pagina : 1)) || 1);
  const result = await getCustomers(q, status, page);
  return <CustomerListView q={q} status={status} page={page} pageSize={CUSTOMER_PAGE} result={result} />;
}
