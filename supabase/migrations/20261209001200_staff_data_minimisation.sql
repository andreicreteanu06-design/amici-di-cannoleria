-- Security fix after the independent audit (findings HIGH-01 and HIGH-02). Earlier migrations are unchanged.
-- The ledger functions (award_stamp, redeem_reward, reverse_stamp_transaction) are not touched.
--
-- 1. HIGH-01: staff no longer read customer data from the tables. Migration 300 let every active employee
--    SELECT customers, loyalty_cards, stamp_transactions, reward_redemptions and referrals, so a staff
--    session plus the public API key could list every name, phone number and email, bypassing the
--    masking, the rate limit and the audit of the staff functions (migration 800). Now only the owner
--    (active admin) reads those tables; staff see their own employee row; the counter keeps working
--    through the SECURITY DEFINER staff functions. Customers' own policies (migration 400) are unchanged.
--    Policy names stay the same; only who they let through changes.
-- 2. HIGH-02: award_stamp_by_phone gets the phone lookup's protections: E.164 check, the same limit
--    (30 lookups per employee per 10 minutes, shared with staff_find_customer) and a customer.lookup
--    audit row for every attempt. After the lookup, a refusal or error is returned as {"error": code}
--    instead of raised: an exception would roll back the audit row, so it would be neither counted nor logged.
--    staff_find_customer does the same for a replaced or blocked card and a blocked customer.
-- 3. Both phone functions check the limit through one helper: a per-employee advisory lock before
--    counting, so an employee's simultaneous calls cannot pass the limit together, and a refused call
--    recorded as customer.lookup_rate_limited (not counted), returned as {"error": "lookup_rate_limited"}.

-- ---------------------------------------------------------------- 1. table reads
alter policy customers_read on public.customers using ((select private.is_admin()));
alter policy loyalty_cards_read on public.loyalty_cards using ((select private.is_admin()));
alter policy stamp_transactions_read on public.stamp_transactions using ((select private.is_admin()));
alter policy reward_redemptions_read on public.reward_redemptions using ((select private.is_admin()));
alter policy referrals_read on public.referrals using ((select private.is_admin()));
-- Own row while active (the app's role check reads it); the owner sees everyone.
alter policy employees_read on public.employees
  using ((select private.is_admin()) or (auth_user_id = (select auth.uid()) and status = 'active'));

-- ---------------------------------------------------------------- 2. the shared lookup limit
-- 30 lookups per employee per 10 minutes for both phone functions, counted from customer.lookup audit
-- rows. The employee's transaction-level advisory lock (held until the call commits or rolls back) makes a
-- second call of the same employee wait, then count the rows of the call that finished. Other employees
-- never wait. Returns false when the limit is reached; the caller then answers lookup_rate_limited.
-- A refused call is recorded as customer.lookup_rate_limited, which the count ignores, with no customer
-- and nothing about the number.
-- shortcut: at most one refused row per employee per minute, so a flood of refused calls cannot fill the
-- log; the owner sees that the limit was hit, not how many times. Store a count if that is ever needed.
create function private.phone_lookup_allowed(p_emp public.employees) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('customer.lookup:' || p_emp.id::text, 0));
  if (select count(*) from public.audit_logs a
      where a.actor_employee_id = p_emp.id and a.action = 'customer.lookup'
        and a.created_at > now() - interval '10 minutes') < 30 then
    return true;
  end if;
  if not exists (select 1 from public.audit_logs a
                 where a.actor_employee_id = p_emp.id and a.action = 'customer.lookup_rate_limited'
                   and a.created_at > now() - interval '1 minute') then
    perform private.audit(p_emp, 'customer.lookup_rate_limited', 'customers', null, '{}'::jsonb);
  end if;
  return false;
end $$;
revoke execute on function private.phone_lookup_allowed(public.employees) from public, anon, authenticated;

-- Same as migration 800 except the helper above, and refusals after the lookup row returned as
-- {"error": code} (only the code, nothing about the customer) instead of raised, which would roll
-- the row back. Same signature and grants.
create or replace function public.staff_find_customer(p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_customer public.customers;
  v_card public.loyalty_cards;
begin
  v_emp := private.require_employee(array['admin', 'staff']);
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid_phone';
  end if;
  if not private.phone_lookup_allowed(v_emp) then
    return jsonb_build_object('error', 'lookup_rate_limited');
  end if;

  select * into v_customer from public.customers c where c.phone_e164 = p_phone;
  perform private.audit(v_emp, 'customer.lookup', 'customers', v_customer.id,
                        jsonb_build_object('found', v_customer.id is not null));
  if v_customer.id is null then
    return null;
  end if;

  select * into v_card from public.loyalty_cards c where c.customer_id = v_customer.id and c.status = 'active';
  if not found then
    return jsonb_build_object('error',
      case when v_customer.status <> 'active' then 'customer_not_active' else 'card_not_active' end);
  end if;
  -- staff_card_summary refuses a blocked customer whose card is still active (customer_not_active).
  begin
    return private.staff_card_summary(v_card);
  exception when raise_exception then
    return jsonb_build_object('error', sqlerrm);
  end;
end $$;

-- ---------------------------------------------------------------- 3. stamp without the QR
-- Same signature and grants (CREATE OR REPLACE keeps them).
create or replace function public.award_stamp_by_phone(
  p_phone text,
  p_idempotency_key uuid,
  p_receipt_amount numeric default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_customer public.customers;
  v_token text;
  v_result jsonb;
begin
  v_emp := private.require_employee(array['admin', 'staff']);
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid_phone';
  end if;
  if p_idempotency_key is null then
    raise exception 'idempotency_key_required';
  end if;
  if not private.phone_lookup_allowed(v_emp) then
    return jsonb_build_object('error', 'lookup_rate_limited');
  end if;

  select * into v_customer from public.customers c where c.phone_e164 = p_phone;
  perform private.audit(v_emp, 'customer.lookup', 'customers', v_customer.id,
                        jsonb_build_object('found', v_customer.id is not null, 'via', 'award_by_phone'));
  select k.qr_token into v_token from public.loyalty_cards k
  where k.customer_id = v_customer.id and k.status = 'active';
  if v_token is null then
    return jsonb_build_object('error', 'card_not_found');
  end if;

  -- The stamp and its audit row run in a subtransaction: any error undoes both (no partial stamp) and
  -- comes back as {"error": code} while the lookup row above is kept. award_stamp's refusals keep their
  -- stable code (RAISE with a snake_case message); anything else is stamp_failed, never PostgreSQL's text.
  -- A cancelled statement (statement timeout) is not caught: the whole call rolls back.
  begin
    v_result := public.award_stamp(v_token, p_idempotency_key, p_receipt_amount, null);
    if not (v_result ->> 'duplicate')::boolean then
      perform private.audit(v_emp, 'stamp.award_without_qr', 'stamp_transactions',
                            (v_result ->> 'transaction_id')::uuid, '{}'::jsonb);
    end if;
  exception when others then
    return jsonb_build_object('error',
      case when sqlstate = 'P0001' and sqlerrm ~ '^[a-z_]+$' then sqlerrm else 'stamp_failed' end);
  end;
  return v_result - 'transaction_id';
end $$;
