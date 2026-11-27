import "server-only";
import { redirect } from "next/navigation";
import { describeCard, type CardView, type ProgramRow, type RewardRow } from "@/lib/card-view";
import { createClient } from "@/lib/supabase/server";

export type Customer = { id: string; fullName: string; phone: string; email: string | null; createdAt: string };

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * The signed-in customer (verified Supabase session + an active, linked customers row), or null.
 * RLS also limits the query to the caller's own row.
 */
export async function getCurrentCustomer(supabase?: SupabaseServerClient): Promise<Customer | null> {
  const client = supabase ?? (await createClient());
  const { data, error } = await client.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) return null;

  const { data: row } = await client
    .from("customers")
    .select("id, full_name, phone_e164, email, created_at")
    .eq("auth_user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return row ? { id: row.id, fullName: row.full_name, phone: row.phone_e164, email: row.email, createdAt: row.created_at } : null;
}

/** Customer page guard: no session → sign-in, session without a customer profile → registration. */
export async function requireCustomer(): Promise<Customer> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/card/intrare");
  const customer = await getCurrentCustomer(supabase);
  if (!customer) redirect("/inscriere?neinscris=1");
  return customer;
}

export type Transaction = { id: string; type: string; delta: number; created_at: string };
export type Consent = { purpose: string; text_version: string; status: string; collection_method: string; created_at: string };

export type CardData = {
  customer: Customer;
  card: { id: string; qrToken: string; createdAt: string } | null;
  balance: number;
  view: CardView;
  transactions: Transaction[];
};

/** Everything the card page shows, read with the customer's own session (RLS applies to every query). */
export async function getCardData(): Promise<CardData> {
  const customer = await requireCustomer();
  const supabase = await createClient();

  const [{ data: card }, { data: programs }] = await Promise.all([
    supabase.from("loyalty_cards").select("id, qr_token, created_at").eq("status", "active").maybeSingle(),
    supabase.from("loyalty_programs").select("id, name, status, stamp_threshold, stamp_inactivity_expiry_days").in("status", ["active", "paused"]).order("status").order("updated_at", { ascending: false }).limit(1),
  ]);
  const program = (programs?.[0] ?? null) as (ProgramRow & { id: string }) | null;

  const [{ data: rewards }, { data: balance }, { data: transactions }] = await Promise.all([
    program
      ? supabase.from("rewards").select("id, name, description, required_stamps, valid_from, valid_until").eq("program_id", program.id)
      : Promise.resolve({ data: [] as RewardRow[] }),
    card ? supabase.rpc("calculate_stamp_balance", { p_card_id: card.id }) : Promise.resolve({ data: 0 }),
    card
      ? supabase.from("stamp_transactions").select("id, type, delta, created_at").eq("card_id", card.id).order("created_at", { ascending: false }).limit(10)
      : Promise.resolve({ data: [] as Transaction[] }),
  ]);

  return {
    customer,
    card: card ? { id: card.id, qrToken: card.qr_token, createdAt: card.created_at } : null,
    balance: (balance as number | null) ?? 0,
    view: describeCard({ program, rewards: (rewards ?? []) as RewardRow[], balance: (balance as number | null) ?? 0, now: new Date() }),
    transactions: (transactions ?? []) as Transaction[],
  };
}

/** The customer's consent history, newest first (RLS: own rows only). */
export async function getConsents(): Promise<{ customer: Customer; consents: Consent[] }> {
  const customer = await requireCustomer();
  const supabase = await createClient();
  const { data } = await supabase
    .from("consents")
    .select("purpose, text_version, status, collection_method, created_at")
    .order("created_at", { ascending: false });
  return { customer, consents: (data ?? []) as Consent[] };
}
