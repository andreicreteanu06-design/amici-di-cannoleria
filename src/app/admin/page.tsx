import { AdminLoading } from "@/components/admin/ui";
import { Suspense } from "react";
import { OverviewView } from "@/components/admin/views";
import { bucharestDay } from "@/lib/admin-view";
import { getAnalytics, getOverview } from "@/lib/admin";
import { requireEmployee } from "@/lib/auth";
import { getRecentOperations } from "@/lib/staff";

export default function AdminHome() {
  return (
    <Suspense fallback={<AdminLoading card />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await requireEmployee(["admin"]);
  const now = new Date();
  const [o, recent, last14] = await Promise.all([getOverview(), getRecentOperations(), getAnalytics(bucharestDay(now, -13), bucharestDay(now))]);
  return <OverviewView o={o} recent={recent} last14={last14} now={now} />;
}
