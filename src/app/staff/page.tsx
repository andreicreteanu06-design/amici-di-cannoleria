import { Suspense } from "react";
import { SectionLoading, SectionPlaceholder } from "@/components/section-placeholder";
import { requireEmployee } from "@/lib/auth";

export default function StaffPage() {
  return (
    <Suspense fallback={<SectionLoading />}>
      <StaffHome />
    </Suspense>
  );
}

async function StaffHome() {
  const employee = await requireEmployee(["admin", "staff"]);
  return <SectionPlaceholder title="Panou personal" phase="acordare ștampile și recompense" employee={employee} />;
}
