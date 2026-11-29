import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminLoading } from "@/components/admin/ui";
import { requireEmployee } from "@/lib/auth";

export const metadata: Metadata = { title: "Panou proprietar · Amici di Cannoleria" };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense
      fallback={
        <AdminShell>
          <AdminLoading />
        </AdminShell>
      }
    >
      <OwnerFrame>{children}</OwnerFrame>
    </Suspense>
  );
}

async function OwnerFrame({ children }: { children: React.ReactNode }) {
  const employee = await requireEmployee(["admin"]);
  return <AdminShell employee={employee}>{children}</AdminShell>;
}
