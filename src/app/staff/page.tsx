import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivityList } from "@/components/staff/activity-list";
import { StaffDesk } from "@/components/staff/staff-desk";
import { StaffShell } from "@/components/staff/staff-shell";
import { requireEmployee } from "@/lib/auth";
import { getProgramState, getRecentOperations } from "@/lib/staff";

export const metadata: Metadata = { title: "Ghișeu · Amici di Cannoleria" };

export default function StaffPage() {
  return (
    <Suspense
      fallback={
        <StaffShell>
          <p role="status" className="text-ink/70">
            Se încarcă…
          </p>
        </StaffShell>
      }
    >
      <StaffHome />
    </Suspense>
  );
}

async function StaffHome() {
  const employee = await requireEmployee(["admin", "staff"]);
  const [program, operations] = await Promise.all([getProgramState(), getRecentOperations()]);
  return (
    <StaffShell employee={employee}>
      <StaffDesk program={program} />
      <section aria-labelledby="activity-title" className="flex flex-col gap-3 pt-4">
        <h2 id="activity-title" className="text-lg font-semibold">
          Activitate
        </h2>
        <ActivityList operations={operations} now={new Date()} />
      </section>
    </StaffShell>
  );
}
