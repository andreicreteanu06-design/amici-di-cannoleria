-- HIGH-03 (H-1): staff and owner rights need a session whose CURRENT sign-in method is a password.
-- A recovery link, an email magic link or an OTP gives a full Supabase session (amr "otp", "magiclink",
-- "recovery"); until now private.require_employee, is_employee and is_admin checked only auth.uid() and the
-- employee's status, so such a session could call every staff and owner function and read every staff and
-- owner table, also directly through PostgREST. Staff and owner sign in only with email and password.
--
-- Customers keep signing in by SMS code (amr "otp"): their functions and policies check
-- private.current_customer_id() and are unchanged. The recovery flow (setting a new password) gets one narrow
-- function that says only whether the caller is an active employee. Replaced functions keep their signature,
-- owner and grants (CREATE OR REPLACE keeps them). Earlier migrations are unchanged.
--
-- Covered: every staff_* and admin_* function, award_stamp, award_stamp_by_phone, redeem_reward and
-- reverse_stamp_transaction (all through require_employee), rotate_card_qr_token's owner branch (is_admin),
-- and every staff/owner policy (is_employee / is_admin), including the employee's own row.

-- ---------------------------------------------------------------- 1. the session check
-- Supabase Auth puts amr in the access token as [{"method": ..., "timestamp": ...}, ...], most recent first
-- (sessions.go, CalculateAALAndAMR). The latest timestamp decides, not the order, and every entry with it
-- must be "password". A missing, empty or malformed claim answers false. Same rule as isPasswordSession() in
-- src/lib/auth.ts. Not executable by API roles: only the security definer guards below call it.
create function private.is_password_session() returns boolean
language plpgsql stable set search_path = '' as $$
declare
  v_amr jsonb := auth.jwt() -> 'amr';
  v_entry jsonb;
  v_latest numeric;
begin
  if v_amr is null or jsonb_typeof(v_amr) <> 'array' or jsonb_array_length(v_amr) = 0 then
    return false;
  end if;
  for v_entry in select e.value from jsonb_array_elements(v_amr) e loop
    if jsonb_typeof(v_entry) <> 'object'
       or jsonb_typeof(v_entry -> 'method') is distinct from 'string'
       or jsonb_typeof(v_entry -> 'timestamp') is distinct from 'number' then
      return false;
    end if;
    v_latest := greatest(v_latest, (v_entry ->> 'timestamp')::numeric);
  end loop;
  return not exists (
    select 1 from jsonb_array_elements(v_amr) e
    where (e.value ->> 'timestamp')::numeric = v_latest and e.value ->> 'method' <> 'password'
  );
end $$;

revoke execute on function private.is_password_session() from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. the three guards
create or replace function private.require_employee(p_roles text[]) returns public.employees
language plpgsql stable security definer set search_path = '' as $$
declare
  v_emp public.employees;
begin
  select * into v_emp from public.employees e
  where e.auth_user_id = auth.uid() and e.status = 'active' and e.role = any (p_roles);
  if not found or not private.is_password_session() then
    raise exception 'not_authorized' using errcode = 'insufficient_privilege';
  end if;
  return v_emp;
end $$;

create or replace function private.is_employee() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_password_session() and exists (
    select 1 from public.employees e where e.auth_user_id = auth.uid() and e.status = 'active'
  )
$$;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_password_session() and exists (
    select 1 from public.employees e where e.auth_user_id = auth.uid() and e.status = 'active' and e.role = 'admin'
  )
$$;

-- ---------------------------------------------------------------- 3. the employee's own row
-- Was: own row while active, whatever the session. Now also through is_employee(), so a password session.
alter policy employees_read on public.employees
  using ((select private.is_admin()) or (auth_user_id = (select auth.uid()) and status = 'active' and (select private.is_employee())));

-- ---------------------------------------------------------------- 4. the recovery flow's only employee check
-- True when the caller's own account is an active employee, whatever the sign-in method; nothing else (no id,
-- name or role, no other account). The app uses it while a recovery link's session sets a new password
-- (src/lib/auth.ts, isActiveEmployeeAccount); that session gets no other employee access.
create function public.current_user_is_active_employee() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.employees e where e.auth_user_id = auth.uid() and e.status = 'active')
$$;

revoke execute on function public.current_user_is_active_employee() from public, anon;
grant execute on function public.current_user_is_active_employee() to authenticated, service_role;
