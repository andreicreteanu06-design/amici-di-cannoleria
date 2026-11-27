/**
 * Turns the program, rewards and balance into what the customer card shows.
 * Pure: no rule is assumed here, every number comes from the database.
 */

export type ProgramRow = {
  name: string;
  status: string;
  stamp_threshold: number | null;
  stamp_inactivity_expiry_days: number | null;
};

export type RewardRow = {
  id: string;
  name: string;
  description: string | null;
  required_stamps: number;
  valid_from: string | null;
  valid_until: string | null;
};

export type CardReward = RewardRow & { available: boolean };

export type CardView =
  | { state: "draft" }
  | {
      state: "active" | "paused";
      programName: string;
      threshold: number | null;
      progress: number;
      remaining: number | null;
      expiryDays: number | null;
      rewards: CardReward[];
    };

export function describeCard(input: { program: ProgramRow | null; rewards: RewardRow[]; balance: number; now: Date }): CardView {
  const { program, balance, now } = input;
  // Customers never see draft programs (RLS), so "no program" means the program is not live yet.
  if (!program || (program.status !== "active" && program.status !== "paused")) return { state: "draft" };

  const threshold = program.stamp_threshold;
  const inWindow = (r: RewardRow) =>
    (!r.valid_from || new Date(r.valid_from) <= now) && (!r.valid_until || new Date(r.valid_until) > now);

  return {
    state: program.status,
    programName: program.name,
    threshold,
    progress: threshold ? Math.min(balance, threshold) : balance,
    remaining: threshold ? Math.max(threshold - balance, 0) : null,
    expiryDays: program.stamp_inactivity_expiry_days,
    rewards: input.rewards
      .filter(inWindow)
      .sort((a, b) => a.required_stamps - b.required_stamps)
      .map((r) => ({ ...r, available: program.status === "active" && balance >= r.required_stamps })),
  };
}
