import "server-only";
import type { AdminEmployee, CustomerEvent, AdminProgram, AdminRedemption, AdminReward, Analytics, CustomerDetail, CustomerRow, Overview } from "@/lib/admin-view";
import { createClient } from "@/lib/supabase/server";

/**
 * Reads for the owner dashboard. Each admin_* function checks an active owner in the database;
 * pages call requireEmployee(["admin"]) first, so these run only for the owner.
 * A failed read returns null and the page shows an error state instead of made-up numbers.
 */
async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, args);
  return error ? null : (data as T);
}

export const getOverview = () => rpc<Overview>("admin_overview");
/** undefined = could not be loaded; null = no program yet. */
export async function getProgram(): Promise<AdminProgram | null | undefined> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_get_program");
  return error ? undefined : ((data as AdminProgram | null) ?? null);
}
export const getRewards = () => rpc<AdminReward[]>("admin_list_rewards");
export const getRedemptions = () => rpc<AdminRedemption[]>("admin_list_redemptions", { p_limit: 50 });
export const getEmployees = () => rpc<AdminEmployee[]>("admin_list_employees");
export const getCustomer = (id: string) => rpc<CustomerDetail>("admin_customer_detail", { p_customer_id: id });
export const getCustomerEvents = (id: string) => rpc<CustomerEvent[]>("admin_customer_events", { p_customer_id: id });
export const getAnalytics = (from: string, to: string) => rpc<Analytics>("admin_analytics", { p_from: from, p_to: to });

export const CUSTOMER_PAGE = 25;
export const getCustomers = (search: string, status: string | null, page: number) =>
  rpc<{ total: number; rows: CustomerRow[] }>("admin_list_customers", {
    p_search: search || null,
    p_status: status,
    p_limit: CUSTOMER_PAGE,
    p_offset: (page - 1) * CUSTOMER_PAGE,
  });
