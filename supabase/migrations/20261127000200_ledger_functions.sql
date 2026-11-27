-- Ledger operations. Each runs in one transaction (a Postgres function call is
-- atomic) and locks the card row first, so concurrent calls for the same card
-- run one after another. Every call takes an idempotency key: a retry with the
-- same key returns the first result instead of acting twice.
--
-- The write functions are SECURITY DEFINER and identify the caller from
-- auth.uid(); the server must call them with the employee's session, not the
-- secret key. Errors are raised with a stable code as the message.

-- ---------------------------------------------------------------- helpers
create function private.require_employee(p_roles text[]) returns public.employees
language plpgsql stable security definer set search_path = '' as $$
declare
  v_emp public.employees;
begin
  select * into v_emp from public.employees e
  where e.auth_user_id = auth.uid() and e.status = 'active' and e.role = any (p_roles);
  if not found then
    raise exception 'not_authorized' using errcode = 'insufficient_privilege';
  end if;
  return v_emp;
end $$;

create function private.audit(p_emp public.employees, p_action text, p_table text, p_id uuid, p_metadata jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_logs (actor_auth_user_id, actor_employee_id, action, target_table, target_id, metadata)
  values (p_emp.auth_user_id, p_emp.id, p_action, p_table, p_id, p_metadata)
$$;

-- Locks and validates the card behind a QR token.
create function private.lock_active_card(p_qr_token text) returns public.loyalty_cards
language plpgsql security definer set search_path = '' as $$
declare
  v_card public.loyalty_cards;
begin
  select * into v_card from public.loyalty_cards c where c.qr_token = p_qr_token for update;
  if not found then
    raise exception 'card_not_found';
  end if;
  if v_card.status <> 'active' then
    raise exception 'card_not_active';
  end if;
  if (select cu.status from public.customers cu where cu.id = v_card.customer_id) <> 'active' then
    raise exception 'customer_not_active';
  end if;
  return v_card;
end $$;

-- ---------------------------------------------------------------- balance
-- Sum of the card's ledger. Returns 0 when the active program has an inactivity
-- expiry and the last visit (earn, bonus or redemption) is older than that.
-- SECURITY INVOKER: callers only see cards that RLS lets them see.
create function public.calculate_stamp_balance(p_card_id uuid) returns integer
language sql stable security invoker set search_path = '' as $$
  with ledger as (
    select coalesce(sum(t.delta), 0)::integer as raw,
           max(t.created_at) filter (where t.type in ('earn', 'signup_bonus', 'redemption')) as last_visit
    from public.stamp_transactions t
    where t.card_id = p_card_id
  ),
  rule as (
    select p.stamp_inactivity_expiry_days as days from public.loyalty_programs p where p.status = 'active'
  )
  select case when l.last_visit < now() - make_interval(days => r.days) then 0 else l.raw end
  from ledger l left join rule r on true
$$;

-- ---------------------------------------------------------------- award
create function private.award_replay(p_tx public.stamp_transactions, p_qr_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_tx.type <> 'earn' or not exists (
    select 1 from public.loyalty_cards c where c.id = p_tx.card_id and c.qr_token = p_qr_token
  ) then
    raise exception 'idempotency_key_reused';
  end if;
  return jsonb_build_object(
    'transaction_id', p_tx.id,
    'stamps_awarded', p_tx.delta,
    'balance', public.calculate_stamp_balance(p_tx.card_id),
    'duplicate', true
  );
end $$;

create function public.award_stamp(
  p_qr_token text,
  p_idempotency_key uuid,
  p_receipt_amount numeric default null,
  p_visit_reference text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_prog public.loyalty_programs;
  v_card public.loyalty_cards;
  v_existing public.stamp_transactions;
  v_raw integer;
  v_delta integer := 1;
  v_local timestamp := now() at time zone 'Europe/Bucharest';
  v_tx_id uuid;
begin
  v_emp := private.require_employee(array['admin', 'staff']);
  if p_idempotency_key is null then
    raise exception 'idempotency_key_required';
  end if;

  select * into v_existing from public.stamp_transactions t where t.idempotency_key = p_idempotency_key;
  if found then
    return private.award_replay(v_existing, p_qr_token);
  end if;

  select * into v_prog from public.loyalty_programs p where p.status = 'active';
  if not found then
    raise exception 'program_not_active';
  end if;

  v_card := private.lock_active_card(p_qr_token);

  -- A concurrent call with the same key may have committed while we waited for the lock.
  select * into v_existing from public.stamp_transactions t where t.idempotency_key = p_idempotency_key;
  if found then
    return private.award_replay(v_existing, p_qr_token);
  end if;

  if v_prog.min_receipt_amount is not null
     and (p_receipt_amount is null or p_receipt_amount < v_prog.min_receipt_amount) then
    raise exception 'receipt_below_minimum';
  end if;

  if p_visit_reference is not null and exists (
    select 1 from public.stamp_transactions t
    where t.card_id = v_card.id and t.type = 'earn' and t.visit_reference = p_visit_reference
  ) then
    raise exception 'duplicate_visit';
  end if;

  if v_prog.min_minutes_between_stamps is not null and exists (
    select 1 from public.stamp_transactions t
    where t.card_id = v_card.id and t.type = 'earn'
      and t.created_at > now() - make_interval(mins => v_prog.min_minutes_between_stamps)
  ) then
    raise exception 'stamp_too_soon';
  end if;

  -- Record an inactivity expiry in the ledger before the new visit counts.
  select coalesce(sum(t.delta), 0) into v_raw from public.stamp_transactions t where t.card_id = v_card.id;
  if v_raw > 0 and public.calculate_stamp_balance(v_card.id) = 0 then
    insert into public.stamp_transactions (card_id, program_id, type, delta, reason)
    values (v_card.id, v_prog.id, 'expiry', -v_raw, 'inactivity');
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_prog.double_stamp_schedule) e
    where (e ->> 'dow')::integer = extract(dow from v_local)::integer
      and v_local::time >= (e ->> 'start')::time
      and v_local::time < (e ->> 'end')::time
  ) then
    v_delta := 2;
  end if;

  insert into public.stamp_transactions
    (card_id, program_id, type, delta, employee_id, visit_reference, receipt_amount, idempotency_key)
  values (v_card.id, v_prog.id, 'earn', v_delta, v_emp.id, p_visit_reference, p_receipt_amount, p_idempotency_key)
  returning id into v_tx_id;

  perform private.audit(v_emp, 'stamp.award', 'stamp_transactions', v_tx_id,
    jsonb_build_object('card_id', v_card.id, 'delta', v_delta, 'receipt_amount', p_receipt_amount));

  return jsonb_build_object(
    'transaction_id', v_tx_id,
    'stamps_awarded', v_delta,
    'balance', public.calculate_stamp_balance(v_card.id),
    'duplicate', false
  );
end $$;

-- ---------------------------------------------------------------- redeem
create function private.redeem_replay(p_redemption public.reward_redemptions, p_qr_token text, p_reward_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_redemption.reward_id <> p_reward_id or not exists (
    select 1 from public.loyalty_cards c where c.id = p_redemption.card_id and c.qr_token = p_qr_token
  ) then
    raise exception 'idempotency_key_reused';
  end if;
  return jsonb_build_object(
    'redemption_id', p_redemption.id,
    'redemption_reference', p_redemption.redemption_reference,
    'balance', public.calculate_stamp_balance(p_redemption.card_id),
    'duplicate', true
  );
end $$;

create function public.redeem_reward(p_qr_token text, p_reward_id uuid, p_idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_prog public.loyalty_programs;
  v_card public.loyalty_cards;
  v_reward public.rewards;
  v_existing public.reward_redemptions;
  v_tx_id uuid;
  v_redemption public.reward_redemptions;
begin
  v_emp := private.require_employee(array['admin', 'staff']);
  if p_idempotency_key is null then
    raise exception 'idempotency_key_required';
  end if;

  select * into v_existing from public.reward_redemptions r where r.idempotency_key = p_idempotency_key;
  if found then
    return private.redeem_replay(v_existing, p_qr_token, p_reward_id);
  end if;

  select * into v_prog from public.loyalty_programs p where p.status = 'active';
  if not found then
    raise exception 'program_not_active';
  end if;

  v_card := private.lock_active_card(p_qr_token);

  select * into v_existing from public.reward_redemptions r where r.idempotency_key = p_idempotency_key;
  if found then
    return private.redeem_replay(v_existing, p_qr_token, p_reward_id);
  end if;

  select * into v_reward from public.rewards r
  where r.id = p_reward_id and r.program_id = v_prog.id and r.is_active
    and (r.valid_from is null or r.valid_from <= now())
    and (r.valid_until is null or r.valid_until > now());
  if not found then
    raise exception 'reward_not_available';
  end if;

  if public.calculate_stamp_balance(v_card.id) < v_reward.required_stamps then
    raise exception 'insufficient_stamps';
  end if;

  insert into public.stamp_transactions (card_id, program_id, type, delta, employee_id)
  values (v_card.id, v_prog.id, 'redemption', -v_reward.required_stamps, v_emp.id)
  returning id into v_tx_id;

  insert into public.reward_redemptions (card_id, reward_id, employee_id, stamp_transaction_id, idempotency_key)
  values (v_card.id, v_reward.id, v_emp.id, v_tx_id, p_idempotency_key)
  returning * into v_redemption;

  perform private.audit(v_emp, 'reward.redeem', 'reward_redemptions', v_redemption.id,
    jsonb_build_object('card_id', v_card.id, 'reward_id', v_reward.id, 'stamps', v_reward.required_stamps));

  return jsonb_build_object(
    'redemption_id', v_redemption.id,
    'redemption_reference', v_redemption.redemption_reference,
    'balance', public.calculate_stamp_balance(v_card.id),
    'duplicate', false
  );
end $$;

-- ---------------------------------------------------------------- reverse
create function public.reverse_stamp_transaction(p_transaction_id uuid, p_reason text, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_orig public.stamp_transactions;
  v_existing public.stamp_transactions;
  v_raw integer;
  v_tx_id uuid;
begin
  v_emp := private.require_employee(array['admin']);
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'reason_required';
  end if;
  if p_idempotency_key is null then
    raise exception 'idempotency_key_required';
  end if;

  select * into v_orig from public.stamp_transactions t where t.id = p_transaction_id;
  if not found then
    raise exception 'transaction_not_found';
  end if;

  perform 1 from public.loyalty_cards c where c.id = v_orig.card_id for update;

  select * into v_existing from public.stamp_transactions t where t.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.reverses_transaction_id is distinct from p_transaction_id then
      raise exception 'idempotency_key_reused';
    end if;
    return jsonb_build_object(
      'transaction_id', v_existing.id,
      'balance', public.calculate_stamp_balance(v_existing.card_id),
      'duplicate', true
    );
  end if;

  if v_orig.type not in ('earn', 'signup_bonus', 'redemption') then
    raise exception 'not_reversible';
  end if;
  if exists (select 1 from public.stamp_transactions t where t.reverses_transaction_id = v_orig.id) then
    raise exception 'already_reversed';
  end if;

  select coalesce(sum(t.delta), 0) into v_raw from public.stamp_transactions t where t.card_id = v_orig.card_id;
  if v_raw - v_orig.delta < 0 then
    raise exception 'balance_would_be_negative';
  end if;

  insert into public.stamp_transactions
    (card_id, program_id, type, delta, employee_id, reason, reverses_transaction_id, idempotency_key)
  values (v_orig.card_id, v_orig.program_id, 'reversal', -v_orig.delta, v_emp.id, btrim(p_reason), v_orig.id, p_idempotency_key)
  returning id into v_tx_id;

  perform private.audit(v_emp, 'stamp.reverse', 'stamp_transactions', v_tx_id,
    jsonb_build_object('reverses', v_orig.id, 'delta', -v_orig.delta, 'reason', btrim(p_reason)));

  return jsonb_build_object(
    'transaction_id', v_tx_id,
    'balance', public.calculate_stamp_balance(v_orig.card_id),
    'duplicate', false
  );
end $$;
