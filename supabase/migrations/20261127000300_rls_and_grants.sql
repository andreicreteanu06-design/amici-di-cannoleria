-- Row Level Security and privileges.
--
-- Supabase grants every API role (anon, authenticated, service_role) full rights
-- on new objects in public by default. This migration takes those rights back and
-- grants only what Phase 2 needs:
--   * anon (no login): nothing.
--   * authenticated: SELECT, filtered by RLS - active employees see operational
--     data, only the owner (admin) sees consents and audit logs. No direct writes.
--   * stamps, redemptions and reversals happen only through the ledger functions.
--   * service_role keeps full access (it bypasses RLS) for trusted server jobs.
-- Writes for registration (Phase 4) and owner configuration (Phase 6) will be
-- added as dedicated functions in those phases.

-- ---------------------------------------------------------------- RLS helpers
create function private.is_employee() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employees e where e.auth_user_id = auth.uid() and e.status = 'active'
  )
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employees e where e.auth_user_id = auth.uid() and e.status = 'active' and e.role = 'admin'
  )
$$;

-- ---------------------------------------------------------------- schema + function privileges
revoke all on schema private from public;
revoke execute on all functions in schema private from public;
alter default privileges in schema private revoke execute on functions from public;
grant usage on schema private to authenticated;
grant execute on function private.is_employee(), private.is_admin() to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.calculate_stamp_balance(uuid),
  public.award_stamp(text, uuid, numeric, text),
  public.redeem_reward(text, uuid, uuid),
  public.reverse_stamp_transaction(uuid, text, uuid)
to authenticated;
grant execute on all functions in schema public to service_role;

-- Functions created later must be granted explicitly.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------- table privileges
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

grant select on
  public.employees,
  public.customers,
  public.loyalty_cards,
  public.stamp_transactions,
  public.rewards,
  public.reward_redemptions,
  public.loyalty_programs,
  public.offers,
  public.referrals,
  public.consents,
  public.audit_logs
to authenticated;

-- ---------------------------------------------------------------- RLS
alter table public.employees          enable row level security;
alter table public.customers          enable row level security;
alter table public.loyalty_cards      enable row level security;
alter table public.stamp_transactions enable row level security;
alter table public.rewards            enable row level security;
alter table public.reward_redemptions enable row level security;
alter table public.loyalty_programs   enable row level security;
alter table public.offers             enable row level security;
alter table public.referrals          enable row level security;
alter table public.consents           enable row level security;
alter table public.audit_logs         enable row level security;

-- `(select ...)` makes Postgres evaluate the helper once per query, not per row.
create policy employees_read on public.employees for select to authenticated using ((select private.is_employee()));
create policy customers_read on public.customers for select to authenticated using ((select private.is_employee()));
create policy loyalty_cards_read on public.loyalty_cards for select to authenticated using ((select private.is_employee()));
create policy stamp_transactions_read on public.stamp_transactions for select to authenticated using ((select private.is_employee()));
create policy rewards_read on public.rewards for select to authenticated using ((select private.is_employee()));
create policy reward_redemptions_read on public.reward_redemptions for select to authenticated using ((select private.is_employee()));
create policy loyalty_programs_read on public.loyalty_programs for select to authenticated using ((select private.is_employee()));
create policy offers_read on public.offers for select to authenticated using ((select private.is_employee()));
create policy referrals_read on public.referrals for select to authenticated using ((select private.is_employee()));
create policy consents_read on public.consents for select to authenticated using ((select private.is_admin()));
create policy audit_logs_read on public.audit_logs for select to authenticated using ((select private.is_admin()));
