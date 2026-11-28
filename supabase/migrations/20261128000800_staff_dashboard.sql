-- Phase 5: database API for the staff dashboard (/staff). Earlier migrations are unchanged.
--
-- Staff cannot read QR tokens (migration 600), so everything the dashboard shows comes from
-- SECURITY DEFINER functions that check the employee, look the card up and return only what
-- the counter needs: first name + initial, last 3 phone digits, card number, balance,
-- the live program's rules and its rewards. No customer ids, phone numbers, emails or tokens.
--
--   staff_card_preview(qr_token)   after a scan or a typed code; awards nothing
--   staff_find_customer(phone)     lookup by phone; rate limited and audited
--   award_stamp_by_phone(phone,..) owner decision: a stamp without the QR. It calls award_stamp
--                                  unchanged (same rules, locks, idempotency) and is audited
--                                  as 'stamp.award_without_qr' so the owner can review it.
--   staff_recent_operations(limit) the location's latest stamps, redemptions and corrections
--
-- Rewards still need the QR (redeem_reward, unchanged).

-- ---------------------------------------------------------------- display helpers
-- "Maria Ionescu" -> "Maria I."; one word stays as it is.
create function private.customer_label(p_full_name text) returns text
language sql immutable set search_path = '' as $$
  select case when position(' ' in n) > 0
              then split_part(n, ' ', 1) || ' ' || left(regexp_replace(n, '^.* ', ''), 1) || '.'
              else n end
  from (select regexp_replace(btrim(p_full_name), '\s+', ' ', 'g') as n) s
$$;

create function private.phone_hint(p_phone text) returns text
language sql immutable set search_path = '' as $$
  select '••• ' || right(p_phone, 3)
$$;

-- What the counter sees for one card (caller already checked).
create function private.staff_card_summary(p_card public.loyalty_cards) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_customer public.customers;
  v_program public.loyalty_programs;
  v_balance integer;
begin
  select * into v_customer from public.customers c where c.id = p_card.customer_id;
  if v_customer.status <> 'active' then
    raise exception 'customer_not_active';
  end if;
  if p_card.status <> 'active' then
    raise exception 'card_not_active';
  end if;

  select * into v_program from public.loyalty_programs p
  where p.status in ('active', 'paused') order by (p.status = 'active') desc limit 1;
  v_balance := public.calculate_stamp_balance(p_card.id);

  return jsonb_build_object(
    'customer', jsonb_build_object('label', private.customer_label(v_customer.full_name),
                                   'phone_hint', private.phone_hint(v_customer.phone_e164)),
    'card', jsonb_build_object('number', upper(left(replace(p_card.id::text, '-', ''), 8))),
    'balance', v_balance,
    'program', case when v_program.id is null then null else jsonb_build_object(
      'status', v_program.status,
      'name', v_program.name,
      'stamp_threshold', v_program.stamp_threshold,
      'min_receipt_amount', v_program.min_receipt_amount,
      'min_minutes_between_stamps', v_program.min_minutes_between_stamps) end,
    'rewards', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'name', r.name, 'description', r.description,
               'required_stamps', r.required_stamps,
               'available', v_program.status = 'active' and v_balance >= r.required_stamps)
             order by r.required_stamps, r.name)
      from public.rewards r
      where r.program_id = v_program.id and r.is_active
        and (r.valid_from is null or r.valid_from <= now())
        and (r.valid_until is null or r.valid_until > now())), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------- after a scan
create function public.staff_card_preview(p_qr_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_card public.loyalty_cards;
begin
  perform private.require_employee(array['admin', 'staff']);
  select * into v_card from public.loyalty_cards c where c.qr_token = p_qr_token;
  if not found then
    raise exception 'card_not_found';  -- unknown, mistyped and rotated tokens look the same
  end if;
  return private.staff_card_summary(v_card);
end $$;

-- ---------------------------------------------------------------- lookup by phone
-- Rate limit: a security bound against browsing customers by number, not a program rule.
-- shortcut: fixed at 30 lookups per employee per 10 minutes, tune here if the counter needs more.
create function public.staff_find_customer(p_phone text) returns jsonb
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
  if (select count(*) from public.audit_logs a
      where a.actor_employee_id = v_emp.id and a.action = 'customer.lookup'
        and a.created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'lookup_rate_limited';
  end if;

  select * into v_customer from public.customers c where c.phone_e164 = p_phone;
  perform private.audit(v_emp, 'customer.lookup', 'customers', v_customer.id,
                        jsonb_build_object('found', v_customer.id is not null));
  if v_customer.id is null then
    return null;
  end if;

  select * into v_card from public.loyalty_cards c where c.customer_id = v_customer.id and c.status = 'active';
  if not found then
    if v_customer.status <> 'active' then
      raise exception 'customer_not_active';
    end if;
    raise exception 'card_not_active';
  end if;
  return private.staff_card_summary(v_card);
end $$;

-- ---------------------------------------------------------------- stamp without the QR
create function public.award_stamp_by_phone(
  p_phone text,
  p_idempotency_key uuid,
  p_receipt_amount numeric default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_token text;
  v_result jsonb;
begin
  v_emp := private.require_employee(array['admin', 'staff']);
  select k.qr_token into v_token
  from public.customers c join public.loyalty_cards k on k.customer_id = c.id and k.status = 'active'
  where c.phone_e164 = p_phone;
  if v_token is null then
    raise exception 'card_not_found';
  end if;

  -- Same function, rules, locks and idempotency as a scan.
  v_result := public.award_stamp(v_token, p_idempotency_key, p_receipt_amount, null);
  if not (v_result ->> 'duplicate')::boolean then
    perform private.audit(v_emp, 'stamp.award_without_qr', 'stamp_transactions',
                          (v_result ->> 'transaction_id')::uuid, '{}'::jsonb);
  end if;
  return v_result - 'transaction_id';
end $$;

-- ---------------------------------------------------------------- recent operations
create function public.staff_recent_operations(p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_employee(array['admin', 'staff']);
  return (
  select coalesce(jsonb_agg(op order by (op ->> 'at') desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'at', t.created_at,
      'type', t.type,
      'delta', t.delta,
      'customer', private.customer_label(cu.full_name),
      'employee', e.display_name,
      'reward', r.name,
      'reversed', exists (select 1 from public.stamp_transactions x where x.reverses_transaction_id = t.id),
      'without_qr', exists (select 1 from public.audit_logs a
                            where a.action = 'stamp.award_without_qr' and a.target_id = t.id)
    ) as op
    from public.stamp_transactions t
    join public.loyalty_cards k on k.id = t.card_id
    join public.customers cu on cu.id = k.customer_id
    left join public.employees e on e.id = t.employee_id
    left join public.reward_redemptions rr on rr.stamp_transaction_id = t.id
    left join public.rewards r on r.id = rr.reward_id
    where t.type in ('earn', 'redemption', 'reversal')
    order by t.created_at desc, t.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 100)
  ) s);
end $$;

-- ---------------------------------------------------------------- privileges
revoke execute on function
  private.customer_label(text), private.phone_hint(text), private.staff_card_summary(public.loyalty_cards)
from public, anon, authenticated;
revoke execute on function
  public.staff_card_preview(text), public.staff_find_customer(text),
  public.award_stamp_by_phone(text, uuid, numeric), public.staff_recent_operations(integer)
from public, anon;
grant execute on function
  public.staff_card_preview(text), public.staff_find_customer(text),
  public.award_stamp_by_phone(text, uuid, numeric), public.staff_recent_operations(integer)
to authenticated, service_role;
