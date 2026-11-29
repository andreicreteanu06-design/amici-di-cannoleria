import { AdminLoading } from "@/components/admin/ui";
import type { Metadata } from "next";
import { Suspense } from "react";
import { z } from "zod";
import { CustomerDetailView } from "@/components/admin/views";
import { getCustomer } from "@/lib/admin";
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
  return <CustomerDetailView detail={id.success ? await getCustomer(id.data) : null} />;
}
