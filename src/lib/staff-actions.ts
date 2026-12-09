"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentEmployee } from "@/lib/auth";
import { normalizeQrToken } from "@/lib/qr-token";
import { normalizePhone } from "@/lib/registration";
import type { CardSummary, StaffResult } from "@/lib/staff-view";
import { staffMessage } from "@/lib/staff-view";
import { createClient } from "@/lib/supabase/server";

/**
 * Staff operations. Every action checks the employee again (pages and the proxy do not protect
 * Server Actions), validates its input with Zod, and calls a database function with the
 * employee's own session; the database checks the employee, the card and the rules once more.
 * A session that expired or an employee who was disabled is sent to /login.
 */

async function staffClient() {
  const supabase = await createClient();
  if (!(await getCurrentEmployee(supabase))) redirect("/login");
  return supabase;
}

function fail<T>(code: string, program?: CardSummary["program"]): StaffResult<T> {
  if (code === "not_authorized") redirect("/login");
  return { ok: false, code, message: staffMessage(code, program) };
}

const Key = z.uuid();
const Token = z.string().max(200).transform((v, ctx) => normalizeQrToken(v) ?? (ctx.addIssue({ code: "custom" }), z.NEVER));
const Phone = z.string().max(40).transform((v, ctx) => normalizePhone(v) ?? (ctx.addIssue({ code: "custom" }), z.NEVER));
const Receipt = z
  .string()
  .max(20)
  .transform((v) => v.trim().replace(",", "."))
  .refine((v) => v === "" || /^\d{1,6}(\.\d{1,2})?$/.test(v))
  .transform((v) => (v === "" ? null : Number(v)));

/** After a scan or a typed code: who the card belongs to and what can be done. Awards nothing. */
export async function previewCard(rawToken: string): Promise<StaffResult<CardSummary>> {
  const token = Token.safeParse(rawToken);
  if (!token.success) return fail("invalid_token");
  const supabase = await staffClient();
  const { data, error } = await supabase.rpc("staff_card_preview", { p_qr_token: token.data });
  return error ? fail(error.message) : { ok: true, data: data as CardSummary };
}

/** Lookup by phone (rate limited and audited in the database). data = null: no customer. */
export async function findCustomer(rawPhone: string): Promise<StaffResult<{ phone: string; summary: CardSummary } | null>> {
  const phone = Phone.safeParse(rawPhone);
  if (!phone.success) return fail("invalid_phone");
  const supabase = await staffClient();
  const { data, error } = await supabase.rpc("staff_find_customer", { p_phone: phone.data });
  if (error) return fail(error.message);
  // Refusals after the lookup (blocked or replaced card, blocked customer, limit) come back as { error } (migration 1200).
  if (data?.error) return fail(data.error);
  return { ok: true, data: data ? { phone: phone.data, summary: data as CardSummary } : null };
}

const AwardInput = z.object({
  via: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("qr"), token: Token }),
    z.object({ kind: z.literal("phone"), phone: Phone }),
  ]),
  key: Key,
  receipt: Receipt,
});

export type AwardResult = { stampsAwarded: number; balance: number; duplicate: boolean };

/** award_stamp (scan) or award_stamp_by_phone (owner decision, marked "without QR"). Same key = same stamp. */
export async function awardStamp(input: z.input<typeof AwardInput>, program?: CardSummary["program"]): Promise<StaffResult<AwardResult>> {
  const parsed = AwardInput.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues.some((i) => i.path[0] === "receipt") ? "invalid_receipt" : "invalid_input");
  }
  const { via, key, receipt } = parsed.data;
  const supabase = await staffClient();
  const { data, error } =
    via.kind === "qr"
      ? await supabase.rpc("award_stamp", { p_qr_token: via.token, p_idempotency_key: key, p_receipt_amount: receipt })
      : await supabase.rpc("award_stamp_by_phone", { p_phone: via.phone, p_idempotency_key: key, p_receipt_amount: receipt });
  if (error) return fail(error.message, program);
  // award_stamp_by_phone returns refusals as { error } so its lookup audit row survives (migration 1200).
  if (data?.error) return fail(data.error, program);
  return { ok: true, data: { stampsAwarded: data.stamps_awarded, balance: data.balance, duplicate: data.duplicate } };
}

const RedeemInput = z.object({ token: Token, rewardId: z.uuid(), key: Key });

export type RedeemResult = { reference: string; balance: number; duplicate: boolean };

/** redeem_reward: needs the scanned QR. Same key = same redemption. */
export async function redeemReward(input: z.input<typeof RedeemInput>): Promise<StaffResult<RedeemResult>> {
  const parsed = RedeemInput.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const supabase = await staffClient();
  const { data, error } = await supabase.rpc("redeem_reward", {
    p_qr_token: parsed.data.token,
    p_reward_id: parsed.data.rewardId,
    p_idempotency_key: parsed.data.key,
  });
  if (error) return fail(error.message);
  return { ok: true, data: { reference: data.redemption_reference, balance: data.balance, duplicate: data.duplicate } };
}
