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
  if (!customer) {
    // A blocked customer would otherwise land on the registration form.
    const { data: status } = await supabase.rpc("my_customer_status");
    redirect(status === "blocked" ? "/card/suspendat" : "/inscriere?neinscris=1");
  }
  return customer;
}

/**
 * Suspended-card page guard: only a blocked customer stays. Kept apart from requireCustomer, which
 * grants the card and needs an active customer. Returns the customer's own current marketing choice
 * and nothing else (no card, ledger or consent history); null when it cannot be read, so the page
 * claims neither consent nor withdrawal.
 */
export async function requireSuspendedCustomer(): Promise<{ marketing: boolean | null }> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/card/intrare");
  const { data: status } = await supabase.rpc("my_customer_status");
  if (status === "active") redirect("/card");
  if (status !== "blocked") redirect("/inscriere?neinscris=1"); // no profile, staff, owner, anonymized
  const { data: marketing, error } = await supabase.rpc("my_marketing_consent");
  return { marketing: !error && typeof marketing === "boolean" ? marketing : null };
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

/**
 * Everything the card page shows. Card, token, balance and history come from get_my_card(),
 * which returns only the caller's own active card and no internal ledger fields.
 */
export async function getCardData(): Promise<CardData> {
  const customer = await requireCustomer();
  const supabase = await createClient();

  const [{ data: mine }, { data: programs }] = await Promise.all([
    supabase.rpc("get_my_card"),
    supabase.from("loyalty_programs").select("id, name, status, stamp_threshold, stamp_inactivity_expiry_days").in("status", ["active", "paused"]).order("status").order("updated_at", { ascending: false }).limit(1),
  ]);
  const program = (programs?.[0] ?? null) as (ProgramRow & { id: string }) | null;
  const { data: rewards } = program
    ? await supabase.from("rewards").select("id, name, description, required_stamps, valid_from, valid_until").eq("program_id", program.id)
    : { data: [] as RewardRow[] };

  const own = (mine ?? null) as { card: { id: string; qr_token: string; created_at: string } | null; balance: number; transactions: Transaction[] } | null;
  const balance = own?.balance ?? 0;
  return {
    customer,
    card: own?.card ? { id: own.card.id, qrToken: own.card.qr_token, createdAt: own.card.created_at } : null,
    balance,
    view: describeCard({ program, rewards: (rewards ?? []) as RewardRow[], balance, now: new Date() }),
    transactions: own?.transactions ?? [],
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
