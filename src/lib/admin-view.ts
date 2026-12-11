/**
 * Shapes and Romanian messages for the owner dashboard. Pure: shared by server code and
 * client components. Every number comes from the admin_* database functions (migration 900).
 */

export type ProgramStatus = "draft" | "active" | "paused";

export type AdminProgram = {
  id: string;
  name: string;
  status: ProgramStatus;
  stamp_threshold: number | null;
  min_receipt_amount: number | null;
  stamp_inactivity_expiry_days: number | null;
  min_minutes_between_stamps: number | null;
  signup_bonus_stamps: number | null;
  approved_by: string | null;
  approved_at: string | null;
  updated_at: string;
  active_rewards: number;
};

export type AdminReward = {
  id: string;
  name: string;
  description: string | null;
  required_stamps: number;
  is_active: boolean;
  valid_from: string | null;
  valid_until: string | null;
  created_at: string;
  redemptions: number;
  last_redeemed_at: string | null;
};

export type AdminRedemption = { at: string; reference: string; reward: string; cost: number; customer: string; employee: string; reversed: boolean };

export type AdminEmployee = {
  id: string;
  display_name: string;
  role: "admin" | "staff";
  status: "active" | "disabled";
  created_at: string;
  email: string | null;
  stamps: number;
  redemptions: number;
  last_operation_at: string | null;
};

export type CustomerRow = {
  id: string;
  full_name: string;
  phone: string;
  status: "active" | "blocked" | "anonymized";
  created_at: string;
  card_status: string | null;
  balance: number | null;
  last_visit_at: string | null;
};

export type CustomerDetail = {
  customer: { id: string; full_name: string; phone: string; email: string | null; status: CustomerRow["status"]; created_at: string };
  card: { number: string; status: string; created_at: string; balance: number } | null;
  marketing: { status: "granted" | "revoked"; text_version: string; at: string } | null;
  transactions: LedgerRow[];
};

export type LedgerRow = {
  id: string;
  at: string;
  type: string;
  delta: number;
  reason: string | null;
  employee: string | null;
  reward: string | null;
  reversed: boolean;
  /** A later expiry took this operation, or the balance has expired since: reversing it changes no balance (migration 1300). */
  before_expiry: boolean;
};

/** The ledger rows reverse_stamp_transaction accepts: a stamp, signup bonus or reward not reversed yet. The database checks the rest. */
const REVERSIBLE = new Set(["earn", "signup_bonus", "redemption"]);
export const canReverse = (t: LedgerRow) => REVERSIBLE.has(t.type) && !t.reversed;

/** What the owner is told before confirming a reversal. */
export const reversalNote = (t: LedgerRow) =>
  t.before_expiry
    ? "Soldul a expirat după această operație: ștampilele de atunci au expirat deja. Dacă expirarea nu e încă trecută în registru, se trece acum. Se adaugă în registru o corecție fără efect asupra soldului, cu motivul tău; operația rămâne vizibilă, marcată „Anulată”, și nu mai intră în statistici. Soldul de acum nu se schimbă și nu revin ștampile expirate. Anularea nu se poate anula."
    : "Se adaugă o corecție în registru, cu motivul tău; operația rămâne vizibilă, marcată „Anulată”. Soldul se recalculează. Anularea nu se poate anula.";

export type CustomerEvent = { at: string; action: string; by: string; reason: string | null };

export type Overview = {
  program: AdminProgram | null;
  customers_total: number;
  customers_new_30d: number;
  customers_active_30d: number;
  stamps_total: number;
  stamps_30d: number;
  redemptions_total: number;
  redemptions_30d: number;
  first_activity_at: string | null;
};

export type AnalyticsDay = { day: string; registrations: number; stamps: number; redemptions: number; active_customers: number };
export type Analytics = {
  from: string;
  to: string;
  days: AnalyticsDay[];
  totals: { registrations: number; stamps: number; redemptions: number; active_customers: number };
  employees: { name: string; stamps: number; redemptions: number }[];
};

export type AdminResult<T = null> = { ok: true; data: T; message?: string } | { ok: false; message: string };

/** The steps the owner walks to take the program live, and which are done. */
export function programSteps(p: AdminProgram | null) {
  return [
    { id: "draft", label: "Program creat", done: Boolean(p) },
    { id: "rules", label: "Reguli", done: Boolean(p?.stamp_threshold) },
    { id: "rewards", label: "Recompense", done: (p?.active_rewards ?? 0) > 0 },
    { id: "approval", label: "Aprobare", done: Boolean(p?.approved_at) },
    { id: "live", label: "Activ", done: p?.status === "active" },
  ] as const;
}

export const STATUS_LABEL: Record<ProgramStatus, string> = { draft: "Ciornă", active: "Activ", paused: "În pauză" };

const MESSAGES: Record<string, string> = {
  invalid_program: "Verifică valorile: numele are 1–100 de caractere, iar regulile trebuie să fie numere pozitive în limitele afișate.",
  signup_bonus_too_large: "Bonusul de înscriere trebuie să fie mai mic decât numărul de ștampile pentru card complet.",
  program_not_draft: "Regulile și recompensele se schimbă doar când programul e ciornă. Pune programul pe pauză, apoi treci-l în ciornă.",
  stale_program: "Programul a fost modificat între timp (poate din altă fereastră). Reîncarcă pagina și încearcă din nou.",
  program_missing: "Salvează întâi regulile programului.",
  program_needs_threshold: "Lipsește numărul de ștampile pentru card complet.",
  program_needs_reward: "Programul are nevoie de cel puțin o recompensă activă.",
  another_program_active: "Există deja un program activ.",
  invalid_transition: "Această schimbare de stare nu e posibilă acum. Reîncarcă pagina.",
  invalid_reward: "Verifică recompensa: nume de 1–100 de caractere, descriere de cel mult 300, ștampile între 1 și 1.000, iar finalul perioadei după început.",
  reward_not_found: "Recompensa nu mai există. Reîncarcă pagina.",
  reward_redeemed_locked: "Recompensa a fost deja acordată, deci numele și numărul de ștampile rămân neschimbate. Creează o recompensă nouă și dezactiveaz-o pe aceasta.",
  last_active_reward: "E ultima recompensă activă a programului. Adaugă alta sau pune programul în ciornă înainte s-o dezactivezi.",
  invalid_employee: "Verifică datele: email valid, nume de 1–100 de caractere și rolul.",
  auth_user_not_found: "Nu există un cont Supabase cu acest email. Creează-l întâi în Supabase: Authentication → Users → Add user.",
  already_employee: "Acest cont are deja un rol de angajat.",
  employee_needs_email_account: "Contul nu are email. Angajații intră cu email și parolă.",
  employee_is_customer: "Acest cont aparține unui client și nu poate deveni cont de angajat.",
  employee_not_found: "Angajatul nu mai există. Reîncarcă pagina.",
  employee_disabled: "Angajatul este dezactivat. Reactivează-l întâi, apoi trimite linkul.",
  cannot_disable_self: "Nu îți poți dezactiva propriul cont.",
  invalid_filter: "Căutarea e prea lungă sau filtrul nu e valid.",
  customer_not_found: "Clientul nu există.",
  invalid_status_change: "Pentru blocare scrie motivul (3–300 de caractere). Un cont anonimizat nu se mai poate schimba.",
  status_unchanged: "Contul are deja această stare. Reîncarcă pagina.",
  card_not_active: "Clientul nu are un card activ.",
  reset_failed: "Emailul nu a putut fi trimis acum (poate s-a cerut deja unul recent). Încearcă din nou peste câteva minute.",
  rotation_too_soon: "Codul a fost schimbat acum mai puțin de un minut. Încearcă din nou peste un minut.",
  invalid_range: "Alege un interval de cel mult un an, cu data de sfârșit după cea de început.",
  invalid_reversal: "Scrie motivul anulării (3–300 de caractere).",
  reason_required: "Scrie motivul anulării (3–300 de caractere).",
  transaction_not_found: "Operația nu mai există. Reîncarcă pagina.",
  not_reversible: "Doar ștampilele, bonusurile de înscriere și recompensele se pot anula. Corecțiile și expirările rămân așa.",
  already_reversed: "Operația a fost deja anulată. Reîncarcă pagina.",
  balance_would_be_negative:
    "Nu se poate anula: clientul a folosit deja aceste ștampile pentru o recompensă, iar soldul ar deveni negativ. Anulează întâi recompensa.",
  idempotency_key_reused: "Cererea s-a amestecat cu altă anulare. Reîncarcă pagina și încearcă din nou.",
};

export function adminMessage(code: string): string {
  return MESSAGES[code] ?? "Nu am primit răspuns de la server. Reîncarcă pagina și încearcă din nou.";
}

const lei = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 2 });
export const formatLei = (v: number) => `${lei.format(v)} lei`;

/** The Bucharest calendar date (YYYY-MM-DD) of `now` shifted by whole days. */
export function bucharestDay(now: Date, offsetDays = 0): string {
  return new Date(now.getTime() + offsetDays * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Europe/Bucharest" });
}
