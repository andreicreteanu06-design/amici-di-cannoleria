import type { Metadata } from "next";
import { Suspense } from "react";
import { RewardManager } from "@/components/admin/reward-manager";
import { AdminLoading, LoadError, PageHeader } from "@/components/admin/ui";
import { RedemptionLog } from "@/components/admin/views";
import { getProgram, getRedemptions, getRewards } from "@/lib/admin";
import { requireEmployee } from "@/lib/auth";

export const metadata: Metadata = { title: "Recompense · Panou proprietar" };

export default function RewardsPage() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <Rewards />
    </Suspense>
  );
}

async function Rewards() {
  await requireEmployee(["admin"]);
  const [program, rewards, log] = await Promise.all([getProgram(), getRewards(), getRedemptions()]);
  if (program === undefined || rewards === null) return <LoadError what="recompensele" />;
  return (
    <>
      <PageHeader title="Recompense" lead="Ce primește clientul pentru ștampile. Recompensele deja acordate rămân în istoric, cu numele și costul de atunci." />
      <RewardManager rewards={rewards} programStatus={program?.status ?? null} />
      <RedemptionLog items={log} />
    </>
  );
}
