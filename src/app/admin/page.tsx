import { Suspense } from "react";
import { SectionLoading, SectionPlaceholder } from "@/components/section-placeholder";
import { requireEmployee } from "@/lib/auth";

export default function AdminPage() {
  return (
    <Suspense fallback={<SectionLoading />}>
      <AdminHome />
    </Suspense>
  );
}

async function AdminHome() {
  const employee = await requireEmployee(["admin"]);
  return <SectionPlaceholder title="Panou proprietar" phase="rapoarte și administrare" employee={employee} />;
}
