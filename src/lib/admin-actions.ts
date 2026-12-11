"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentEmployee } from "@/lib/auth";
import type { AdminEmployee, AdminProgram, AdminResult } from "@/lib/admin-view";
import { adminMessage } from "@/lib/admin-view";
import { createClient } from "@/lib/supabase/server";

/**
 * Owner operations. Every action checks the owner again (pages and the proxy do not protect
 * Server Actions), validates input with Zod and calls an admin_* database function with the
 * owner's own session; the database checks the owner, locks, validates and audits again.
 */
async function ownerClient() {
  const supabase = await createClient();
  const employee = await getCurrentEmployee(supabase);
  if (!employee) redirect("/login");
  if (employee.role !== "admin") redirect("/staff");
  return supabase;
}

function fail(code: string): AdminResult<never> {
  if (code === "not_authorized") redirect("/login");
  return { ok: false, message: adminMessage(code) };
}

/** "" -> null, "12" -> 12; anything else fails validation. */
const optionalInt = (min: number, max: number) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: "custom" });
        return z.NEVER;
      }
      return n;
    });

const optionalLei = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    if (!/^\d{1,6}([.,]\d{1,2})?$/.test(v) || Number(v.replace(",", ".")) > 100000) {
      ctx.addIssue({ code: "custom" });
      return z.NEVER;
    }
    return Number(v.replace(",", "."));
  });

const ProgramInput = z.object({
  name: z.string().trim().min(1).max(100),
  stamp_threshold: optionalInt(1, 100),
  min_receipt_amount: optionalLei,
  expiry_days: optionalInt(1, 3650),
  min_minutes: optionalInt(1, 1440),
  signup_bonus: optionalInt(1, 100),
  expected_updated_at: z.string().max(40),
});

export async function saveProgram(_prev: AdminResult<AdminProgram> | null, form: FormData): Promise<AdminResult<AdminProgram>> {
  const parsed = ProgramInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail("invalid_program");
  const v = parsed.data;
  const supabase = await ownerClient();
  const { data, error } = await supabase.rpc("admin_save_program", {
    p_name: v.name,
    p_stamp_threshold: v.stamp_threshold,
    p_min_receipt_amount: v.min_receipt_amount,
    p_expiry_days: v.expiry_days,
    p_min_minutes: v.min_minutes,
    p_signup_bonus_stamps: v.signup_bonus,
    p_expected_updated_at: v.expected_updated_at || null,
  });
  if (error) return fail(error.message);
  revalidatePath("/admin", "layout");
  return { ok: true, data: data as AdminProgram, message: "Regulile au fost salvate în ciornă." };
}

const StatusInput = z.object({
  action: z.enum(["approve_and_activate", "pause", "resume", "to_draft"]),
  expected_updated_at: z.string().min(1).max(40),
});

const STATUS_DONE: Record<z.infer<typeof StatusInput>["action"], string> = {
  approve_and_activate: "Regulile sunt aprobate, iar programul e activ. Personalul poate da ștampile.",
  pause: "Programul e în pauză. Nu se mai dau ștampile sau recompense până îl reiei.",
  resume: "Programul e din nou activ.",
  to_draft: "Programul e ciornă. Poți schimba regulile și recompensele, apoi îl aprobi din nou.",
};

export async function setProgramStatus(input: z.input<typeof StatusInput>): Promise<AdminResult<AdminProgram>> {
  const parsed = StatusInput.safeParse(input);
  if (!parsed.success) return fail("invalid_transition");
  const supabase = await ownerClient();
  const { data, error } = await supabase.rpc("admin_set_program_status", {
    p_action: parsed.data.action,
    p_expected_updated_at: parsed.data.expected_updated_at,
  });
  if (error) return fail(error.message);
  revalidatePath("/admin", "layout");
  return { ok: true, data: data as AdminProgram, message: STATUS_DONE[parsed.data.action] };
}

const day = z
  .string()
  .trim()
  .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v))
  .transform((v) => (v === "" ? null : v));

const RewardInput = z.object({
  id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(300),
  required_stamps: optionalInt(1, 1000).refine((v) => v !== null),
  valid_from: day,
  valid_until: day,
});

/** Midnight of a Bucharest calendar day, as an ISO instant (DST-aware). */
function bucharestMidnight(d: string): string {
  const offset =
    new Intl.DateTimeFormat("en", { timeZone: "Europe/Bucharest", timeZoneName: "longOffset" })
      .formatToParts(new Date(`${d}T12:00:00Z`))
      .find((p) => p.type === "timeZoneName")
      ?.value.replace("GMT", "") || "+02:00";
  return new Date(`${d}T00:00:00${offset}`).toISOString();
}
const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Validity is in whole Bucharest days: from 00:00 of the first day to 00:00 after the last. */
export async function saveReward(_prev: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = RewardInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail("invalid_reward");
  const v = parsed.data;
  const supabase = await ownerClient();
  const { error } = await supabase.rpc("admin_save_reward", {
    p_reward_id: v.id,
    p_name: v.name,
    p_description: v.description,
    p_required_stamps: v.required_stamps,
    p_valid_from: v.valid_from ? bucharestMidnight(v.valid_from) : null,
    p_valid_until: v.valid_until ? bucharestMidnight(nextDay(v.valid_until)) : null,
  });
  if (error) return fail(error.message);
  revalidatePath("/admin", "layout");
  return { ok: true, data: null, message: v.id ? "Recompensa a fost actualizată." : "Recompensa a fost adăugată." };
}

const RewardActive = z.object({ id: z.uuid(), active: z.boolean() });

export async function setRewardActive(input: z.input<typeof RewardActive>): Promise<AdminResult> {
  const parsed = RewardActive.safeParse(input);
  if (!parsed.success) return fail("reward_not_found");
  const supabase = await ownerClient();
  const { error } = await supabase.rpc("admin_set_reward_active", { p_reward_id: parsed.data.id, p_active: parsed.data.active });
  if (error) return fail(error.message);
  revalidatePath("/admin", "layout");
  return { ok: true, data: null, message: parsed.data.active ? "Recompensa e activă." : "Recompensa a fost dezactivată." };
}

const EmployeeInput = z.object({
  email: z.email().max(200),
  display_name: z.string().trim().min(1).max(100),
  role: z.enum(["staff", "admin"]),
});

export async function provisionEmployee(_prev: AdminResult | null, form: FormData): Promise<AdminResult> {
  const parsed = EmployeeInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail("invalid_employee");
  const supabase = await ownerClient();
  const { error } = await supabase.rpc("admin_provision_employee", {
    p_email: parsed.data.email,
    p_display_name: parsed.data.display_name,
    p_role: parsed.data.role,
  });
  if (error) return fail(error.message);
  revalidatePath("/admin/angajati");
  return { ok: true, data: null, message: `${parsed.data.display_name} poate intra acum în aplicație cu emailul și parola contului.` };
}

const EmployeeStatus = z.object({ id: z.uuid(), status: z.enum(["active", "disabled"]) });

export async function setEmployeeStatus(input: z.input<typeof EmployeeStatus>): Promise<AdminResult> {
  const parsed = EmployeeStatus.safeParse(input);
  if (!parsed.success) return fail("invalid_employee");
  const supabase = await ownerClient();
  const { error } = await supabase.rpc("admin_set_employee_status", { p_employee_id: parsed.data.id, p_status: parsed.data.status });
  if (error) return fail(error.message);
  revalidatePath("/admin/angajati");
  return { ok: true, data: null, message: parsed.data.status === "disabled" ? "Contul a fost dezactivat." : "Contul e din nou activ." };
}

const CustomerStatusInput = z
  .object({ customerId: z.uuid(), status: z.enum(["active", "blocked"]), reason: z.string().trim().max(300) })
  .refine((v) => v.status === "active" || v.reason.length >= 3);

/** Blocks (with a reason) or unblocks a customer. Ledger and balance are untouched. */
export async function setCustomerStatus(input: z.input<typeof CustomerStatusInput>): Promise<AdminResult> {
  const parsed = CustomerStatusInput.safeParse(input);
  if (!parsed.success) return fail("invalid_status_change");
  const supabase = await ownerClient();
  const { customerId, status, reason } = parsed.data;
  const { error } = await supabase.rpc("admin_set_customer_status", { p_customer_id: customerId, p_status: status, p_reason: reason || null });
  if (error) return fail(error.message);
  revalidatePath("/admin/clienti", "layout");
  return {
    ok: true,
    data: null,
    message: status === "blocked" ? "Clientul a fost blocat. Nu mai poate primi ștampile sau recompense." : "Clientul a fost deblocat.",
  };
}

const CustomerRef = z.object({ customerId: z.uuid() });

/** Replaces a customer's QR code; the card is looked up on the server, the old code stops working at once. */
export async function rotateCustomerQr(input: z.input<typeof CustomerRef>): Promise<AdminResult> {
  const parsed = CustomerRef.safeParse(input);
  if (!parsed.success) return fail("customer_not_found");
  const supabase = await ownerClient();
  const { data: card } = await supabase
    .from("loyalty_cards")
    .select("id")
    .eq("customer_id", parsed.data.customerId)
    .eq("status", "active")
    .maybeSingle();
  if (!card) return fail("card_not_active");
  const { error } = await supabase.rpc("rotate_card_qr_token", { p_card_id: card.id });
  if (error) return fail(error.message);
  revalidatePath("/admin/clienti", "layout");
  return { ok: true, data: null, message: "Codul clientului a fost schimbat. Codul vechi nu mai funcționează." };
}

const ReversalInput = z.object({ transactionId: z.uuid(), reason: z.string().trim().min(3).max(300), key: z.uuid() });

/**
 * Reverses a stamp, signup bonus or reward with a reason. The database appends a reversal row (the original
 * stays), refuses a second reversal, a reversal of a reversal and a negative balance, and audits it. An operation
 * older than the card's last expiry is annulled with no effect on the balance (migration 1300, balance_effect false).
 * The browser keeps the same key until it gets an answer, so a retry or double click is one reversal.
 */
export async function reverseTransaction(input: z.input<typeof ReversalInput>): Promise<AdminResult> {
  const parsed = ReversalInput.safeParse(input);
  if (!parsed.success) return fail("invalid_reversal");
  const supabase = await ownerClient();
  const { transactionId, reason, key } = parsed.data;
  const { data, error } = await supabase.rpc("reverse_stamp_transaction", { p_transaction_id: transactionId, p_reason: reason, p_idempotency_key: key });
  if (error) return fail(error.message);
  revalidatePath("/admin", "layout");
  const message =
    (data as { balance_effect?: boolean } | null)?.balance_effect === false
      ? "Operația a fost anulată. Soldul nu s-a schimbat: ștampilele de atunci expiraseră deja."
      : "Operația a fost anulată. Soldul s-a recalculat din registru.";
  return { ok: true, data: null, message };
}

const EmployeeRef = z.object({ employeeId: z.uuid() });

/**
 * Sends Supabase's password-reset email to an active employee. Owner only; the address is the one stored
 * for that employee (never sent by the browser); the owner never sees or sets the password.
 */
export async function sendEmployeePasswordReset(input: z.input<typeof EmployeeRef>): Promise<AdminResult> {
  const supabase = await ownerClient();
  const parsed = EmployeeRef.safeParse(input);
  if (!parsed.success) return fail("employee_not_found");
  const { data } = await supabase.rpc("admin_list_employees");
  const employee = (data as AdminEmployee[] | null)?.find((e) => e.id === parsed.data.employeeId);
  if (employee?.status === "disabled") return fail("employee_disabled");
  const email = employee?.email;
  if (!email) return fail("employee_not_found");
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error) return fail("reset_failed");
  return { ok: true, data: null, message: `Am trimis linkul pentru o parolă nouă la ${email}. Este valabil o perioadă scurtă.` };
}
