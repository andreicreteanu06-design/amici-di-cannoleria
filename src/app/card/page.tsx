import type { Metadata } from "next";
import { Suspense } from "react";
import { CustomerCard } from "@/components/customer-card";
import { CustomerLoading, CustomerShell } from "@/components/customer-shell";
import { getCardData } from "@/lib/customer";

export const metadata: Metadata = { title: "Cardul meu · Amici di Cannoleria" };

export default function CardPage() {
  return (
    <Suspense fallback={<CustomerLoading />}>
      <Card />
    </Suspense>
  );
}

async function Card() {
  const data = await getCardData();
  return (
    <CustomerShell nav="card" initial={data.customer.fullName.trim().charAt(0).toUpperCase()}>
      <CustomerCard data={data} />
    </CustomerShell>
  );
}
