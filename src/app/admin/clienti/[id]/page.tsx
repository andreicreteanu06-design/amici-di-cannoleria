import { AdminLoading } from "@/components/admin/ui";
import type { Metadata } from "next";
import { Suspense } from "react";
import { z } from "zod";
import { CustomerDetailView } from "@/components/admin/views";
import { getCustomer, getCustomerEvents } from "@/lib/admin";
import { requireEmployee } from "@/lib/auth";

export const metadata: Metadata = { title: "Client · Panou proprietar" };

export default function CustomerPage({ params }: PageProps<"/admin/clienti/[id]">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Customer params={params} />
    </Suspense>
  );
}

async function Customer({ params }: { params: PageProps<"/admin/clienti/[id]">["params"] }) {
  await requireEmployee(["admin"]);
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return <CustomerDetailView detail={null} events={null} />;
  const [detail, events] = await Promise.all([getCustomer(id.data), getCustomerEvents(id.data)]);
  return <CustomerDetailView detail={detail} events={events} />;
}
