/**
 * Shapes and Romanian messages for the staff dashboard. Pure: shared by the server actions
 * and the client components. Every number shown comes from the database.
 */

export type ProgramRules = {
  status: "active" | "paused";
  name: string;
  stamp_threshold: number | null;
  min_receipt_amount: string | number | null;
  min_minutes_between_stamps: number | null;
};

export type StaffReward = { id: string; name: string; description: string | null; required_stamps: number; available: boolean };

/** What staff_card_preview / staff_find_customer return: no ids, tokens or phone numbers. */
export type CardSummary = {
  customer: { label: string; phone_hint: string };
  card: { number: string };
  balance: number;
  program: ProgramRules | null;
  rewards: StaffReward[];
};

export type Operation = {
  at: string;
  type: "earn" | "redemption" | "reversal";
  delta: number;
  customer: string;
  employee: string | null;
  reward: string | null;
  reversed: boolean;
  without_qr: boolean;
};

export type ProgramState = { status: "active" | "paused" | "draft"; name: string | null; stamp_threshold: number | null };

export type StaffResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

const lei = (value: string | number) => `${Number(value).toLocaleString("ro-RO", { maximumFractionDigits: 2 })} lei`;

/** Why stamps and rewards are disabled, or null when the program is active. */
export function programBlocker(program: Pick<ProgramRules, "status"> | ProgramState | null): string | null {
  if (!program || program.status === "draft") {
    return "Programul de fidelitate este în pregătire. Ștampilele și recompensele se pot da după ce proprietarul aprobă regulile.";
  }
  if (program.status === "paused") return "Programul este oprit temporar de proprietar. Nu se pot da ștampile sau recompense.";
  return null;
}

/** Balance changed: recompute which rewards the card can take now (the database checks again). */
export function withBalance(summary: CardSummary, balance: number): CardSummary {
  const active = summary.program?.status === "active";
  return {
    ...summary,
    balance,
    rewards: summary.rewards.map((r) => ({ ...r, available: active && balance >= r.required_stamps })),
  };
}

const MESSAGES: Record<string, string> = {
  invalid_token: "Codul nu este corect. Are 64 de caractere (cifre și literele a–f); spațiile nu contează.",
  invalid_phone: "Introdu un număr de mobil valid, de exemplu 0722 123 456.",
  invalid_input: "Datele trimise nu sunt corecte. Reîncearcă.",
  invalid_receipt: "Scrie suma de pe bon, de exemplu 25 sau 25,50.",
  card_not_found: "Card necunoscut. Poate codul e greșit sau clientul a primit un cod nou: cere-i să redeschidă cardul.",
  card_not_active: "Cardul este blocat sau înlocuit. Clientul trebuie să vorbească cu proprietarul.",
  customer_not_active: "Contul clientului nu este activ. Clientul trebuie să vorbească cu proprietarul.",
  program_not_active: programBlocker(null)!,
  reward_not_available: "Recompensa nu mai este disponibilă.",
  insufficient_stamps: "Clientul nu are destule ștampile pentru această recompensă.",
  idempotency_key_reused: "Operația nu a putut fi confirmată. Scanează din nou cardul.",
  network_lookup: "Nu am primit răspuns de la server. Verifică conexiunea și încearcă din nou.",
  lookup_rate_limited: "Prea multe căutări într-un timp scurt. Așteaptă câteva minute.",
  duplicate_visit: "Această vizită are deja ștampilă.",
  // award_stamp_by_phone: an unexpected database error, rolled back before anything was recorded (migration 1200).
  stamp_failed: "Ștampila nu a fost înregistrată. Încearcă din nou.",
};

/** Romanian text for a database or validation code. Unknown errors never claim nothing happened. */
export function staffMessage(code: string, program?: ProgramRules | null): string {
  if (code === "receipt_below_minimum" && program?.min_receipt_amount != null) {
    return `Suma bonului este sub minimul stabilit de proprietar (${lei(program.min_receipt_amount)}).`;
  }
  if (code === "stamp_too_soon" && program?.min_minutes_between_stamps != null) {
    return `Clientul a primit deja o ștampilă. Între două ștampile trebuie să treacă ${program.min_minutes_between_stamps} minute.`;
  }
  return (
    MESSAGES[code] ??
    "Nu am primit răspuns de la server. Încearcă din nou: o ștampilă sau o recompensă nu se va înregistra de două ori."
  );
}
