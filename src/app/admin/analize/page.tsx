import { AdminLoading } from "@/components/admin/ui";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ANALYTICS_PRESETS, AnalyticsView } from "@/components/admin/views";
import { bucharestDay } from "@/lib/admin-view";
import { getAnalytics } from "@/lib/admin";
import { requireEmployee } from "@/lib/auth";

export const metadata: Metadata = { title: "Analize · Panou proprietar" };

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export default function AnalyticsPage({ searchParams }: PageProps<"/admin/analize">) {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Analytics searchParams={searchParams} />
    </Suspense>
  );
}

async function Analytics({ searchParams }: { searchParams: PageProps<"/admin/analize">["searchParams"] }) {
  await requireEmployee(["admin"]);
  const sp = await searchParams;
  const now = new Date();
  const today = bucharestDay(now);
  const custom = isDay(sp.de_la) && isDay(sp.pana_la);
  const preset = ANALYTICS_PRESETS.find((p) => String(p) === sp.zile) ?? (custom ? null : 30);
  const from = preset ? bucharestDay(now, -(preset - 1)) : (sp.de_la as string);
  const to = preset ? today : (sp.pana_la as string);
  // the database rejects reversed or longer-than-a-year ranges; the view then shows why
  const data = await getAnalytics(from, to);
  return <AnalyticsView data={data} preset={preset} from={from} to={to} today={today} />;
}
