import type { Metadata } from "next";
import { Suspense } from "react";
import { EmployeeManager } from "@/components/admin/employee-manager";
import { AdminLoading, LoadError, PageHeader } from "@/components/admin/ui";
import { getEmployees } from "@/lib/admin";
import { requireEmployee } from "@/lib/auth";

export const metadata: Metadata = { title: "Angajați · Panou proprietar" };

export default function EmployeesPage() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Employees />
    </Suspense>
  );
}

async function Employees() {
  const me = await requireEmployee(["admin"]);
  const employees = await getEmployees();
  if (!employees) return <LoadError what="angajații" />;
  return (
    <>
      <PageHeader
        title="Angajați"
        lead="Cine poate da ștampile și recompense. Un cont dezactivat pierde accesul la următoarea acțiune; istoricul lui rămâne."
      />
      <EmployeeManager employees={employees} selfId={me.id} />
    </>
  );
}
