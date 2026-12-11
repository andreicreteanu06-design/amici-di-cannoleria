/**
 * Catalog checks shared by the local database tests (tests/db) and the hosted Supabase check
 * (tests/integration/hosted-schema.test.ts), so both assert the same security shape.
 * A new function, grant or policy must be added here on purpose.
 */
type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

/** Everything a signed-in user may execute: the ledger, customer, staff and owner APIs and the RLS helpers. */
export const AUTHENTICATED_API = [
  "private.card_last_visit",
  "private.current_customer_id",
  "private.inactivity_expired",
  "private.is_admin",
  "private.is_employee",
  "public.admin_analytics",
  "public.admin_customer_detail",
  "public.admin_customer_events",
  "public.admin_get_program",
  "public.admin_list_customers",
  "public.admin_list_employees",
  "public.admin_list_redemptions",
  "public.admin_list_rewards",
  "public.admin_overview",
  "public.admin_provision_employee",
  "public.admin_save_program",
  "public.admin_save_reward",
  "public.admin_set_customer_status",
  "public.admin_set_employee_status",
  "public.admin_set_program_status",
  "public.admin_set_reward_active",
  "public.award_stamp",
  "public.award_stamp_by_phone",
  "public.calculate_stamp_balance",
  "public.current_user_is_active_employee",
  "public.get_my_card",
  "public.my_customer_status",
  "public.my_marketing_consent",
  "public.redeem_reward",
  "public.register_customer",
  "public.reverse_stamp_transaction",
  "public.rotate_card_qr_token",
  "public.set_marketing_consent",
  "public.staff_card_preview",
  "public.staff_find_customer",
  "public.staff_recent_operations",
  "public.withdraw_my_marketing_consent",
];

/** SELECT-only policies for `authenticated`, nothing else. */
export const POLICIES = [
  "audit_logs.audit_logs_read",
  "consents.consents_read",
  "consents.consents_read_own",
  "customers.customers_read",
  "customers.customers_read_own",
  "employees.employees_read",
  "loyalty_cards.loyalty_cards_read",
  "loyalty_programs.loyalty_programs_read",
  "loyalty_programs.loyalty_programs_read_live",
  "offers.offers_read",
  "program_state_changes.program_state_changes_read",
  "referrals.referrals_read",
  "reward_redemptions.reward_redemptions_read",
  "rewards.rewards_read",
  "rewards.rewards_read_live",
  "stamp_transactions.stamp_transactions_read",
];

const names = (rows: Record<string, unknown>[], key = "fn") => rows.map((r) => String(r[key]));

export async function executableBy(q: Query, role: string): Promise<string[]> {
  const { rows } = await q(
    `select n.nspname || '.' || p.proname as fn
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and has_function_privilege($1, p.oid, 'execute')
      order by 1`,
    [role],
  );
  return names(rows);
}

export async function executableByPublic(q: Query): Promise<string[]> {
  const { rows } = await q(
    `select n.nspname || '.' || p.proname as fn
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
            lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where n.nspname in ('public', 'private') and a.grantee = 0 and a.privilege_type = 'EXECUTE'`,
  );
  return names(rows);
}

/** search_path setting and owner of every function in public and private. */
export async function functionSettings(q: Query) {
  const { rows } = await q(
    `select n.nspname || '.' || p.proname as fn, p.proconfig, pg_get_userbyid(p.proowner) as owner
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')`,
  );
  return rows as { fn: string; proconfig: string[] | null; owner: string }[];
}

/** Table grants beyond "authenticated may SELECT public tables". Expected: none. */
export async function extraTableGrants(q: Query) {
  const { rows } = await q(
    `select grantee, table_schema || '.' || table_name as t, privilege_type
       from information_schema.role_table_grants
      where grantee in ('anon', 'authenticated', 'PUBLIC') and table_schema in ('public', 'private')
        and not (grantee = 'authenticated' and privilege_type = 'SELECT' and table_schema = 'public')`,
  );
  return rows;
}

/** Columns of loyalty_cards that `authenticated` may read. qr_token must not be one of them. */
export async function readableCardColumns(q: Query): Promise<string[]> {
  const { rows } = await q(
    `select column_name from information_schema.column_privileges
      where grantee = 'authenticated' and table_name = 'loyalty_cards' and privilege_type = 'SELECT' order by 1`,
  );
  return names(rows, "column_name");
}

export async function policies(q: Query) {
  const { rows } = await q(
    `select tablename, policyname, cmd, roles::text as roles, permissive from pg_policies where schemaname = 'public' order by 1, 2`,
  );
  return rows as { tablename: string; policyname: string; cmd: string; roles: string; permissive: string }[];
}

export async function tablesWithoutRls(q: Query): Promise<string[]> {
  const { rows } = await q(
    "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity order by 1",
  );
  return names(rows, "relname");
}

/** One object only each migration 100 → 1500 creates or changes; all true once every file was applied. */
export const ALL_MIGRATIONS_APPLIED = {
  m100: true, m200: true, m300: true, m400: true, m500: true, m600: true, m700: true, m800: true, m900: true, m1000: true, m1100: true, m1200: true,
  m1300: true, m1400: true, m1500: true,
};

export async function migrationMarkers(q: Query) {
  const { rows } = await q(`select
      to_regclass('public.audit_logs') is not null as m100,
      to_regprocedure('public.award_stamp(text, uuid, numeric, text)') is not null as m200,
      to_regprocedure('private.is_admin()') is not null as m300,
      to_regprocedure('public.register_customer(text, text, boolean, text, text, boolean, text)') is not null as m400,
      to_regprocedure('private.hook_before_user_created(jsonb)') is not null as m500,
      to_regclass('private.consent_text_versions') is not null and to_regclass('private.staff_signup_allowlist') is null as m600,
      exists (select 1 from pg_trigger where tgname = 'employees_check_auth_user') as m700,
      to_regprocedure('public.staff_card_preview(text)') is not null as m800,
      to_regprocedure('public.admin_overview()') is not null as m900,
      coalesce((select prosrc like '%rotation_too_soon%' from pg_proc where oid = to_regprocedure('public.rotate_card_qr_token(uuid)')), false) as m1000,
      coalesce((select prosrc like '%''id'', t.id,%' from pg_proc where oid = to_regprocedure('public.admin_customer_detail(uuid)')), false) as m1100,
      coalesce((select prosrc like '%lookup_rate_limited%' from pg_proc where oid = to_regprocedure('public.award_stamp_by_phone(text, uuid, numeric)')), false)
        and exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'customers_read' and qual like '%is_admin%') as m1200,
      to_regclass('public.program_state_changes') is not null as m1300,
      to_regprocedure('public.current_user_is_active_employee()') is not null
        and coalesce((select prosrc like '%is_password_session%' from pg_proc where oid = to_regprocedure('private.require_employee(text[])')), false) as m1400,
      to_regprocedure('public.withdraw_my_marketing_consent()') is not null
        and coalesce((select prosrc like '%clock_timestamp%' from pg_proc
                       where oid = to_regprocedure('public.register_customer(text, text, boolean, text, text, boolean, text)')), false) as m1500`);
  return rows[0];
}
