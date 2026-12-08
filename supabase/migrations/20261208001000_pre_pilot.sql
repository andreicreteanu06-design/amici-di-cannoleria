-- Phase 8A: pre-pilot fixes. Earlier migrations are unchanged.
-- 1. rotate_card_qr_token: same rights as before (the customer for their own active card, an active
--    owner for any card), plus a repeat guard and "who" in the audit row. The card row lock already
--    serializes concurrent requests; the guard makes the second one fail instead of rotating twice.
-- 2. admin_set_customer_status: owner-only block/unblock with a reason. Blocking stops every loyalty
--    operation (the ledger and staff functions already refuse customers that are not active) and
--    keeps the ledger and balance untouched.
-- 3. admin_customer_events: the owner's view of blocks, unblocks and QR rotations (no tokens).
-- 4. my_customer_status: lets a signed-in customer see only their own status, so a blocked customer
--    gets a clear message instead of the registration form.

-- ---------------------------------------------------------------- 1. QR rotation
create or replace function public.rotate_card_qr_token(p_card_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_card public.loyalty_cards;
  v_owner boolean := private.is_admin();
begin
  select * into v_card from public.loyalty_cards c where c.id = p_card_id for update;
  -- Same answer for "no such card" and "not yours": ids reveal nothing.
  -- coalesce: for a non-customer current_customer_id() is NULL, and NOT (false OR NULL) would let them through.
  if not found or not (v_owner or coalesce(v_card.customer_id = private.current_customer_id(), false)) then
    raise exception 'not_authorized' using errcode = 'insufficient_privilege';
  end if;
  if v_card.status <> 'active' then
    raise exception 'card_not_active';
  end if;
  -- Repeat guard (anti double-tap and abuse, not a business rule): one rotation per card per minute.
  if exists (select 1 from public.audit_logs a
             where a.target_table = 'loyalty_cards' and a.target_id = p_card_id
               and a.action = 'card.qr_rotated' and a.created_at > now() - interval '1 minute') then
    raise exception 'rotation_too_soon';
  end if;

  update public.loyalty_cards
     set qr_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
   where id = p_card_id;

  insert into public.audit_logs (actor_auth_user_id, actor_employee_id, action, target_table, target_id, metadata)
  values (auth.uid(),
          (select e.id from public.employees e where e.auth_user_id = auth.uid() and e.status = 'active'),
          'card.qr_rotated', 'loyalty_cards', p_card_id,
          jsonb_build_object('by', case when v_owner then 'owner' else 'customer' end));
  return jsonb_build_object('card_id', p_card_id);
end $$;

-- ---------------------------------------------------------------- 2. block / unblock
create function public.admin_set_customer_status(p_customer_id uuid, p_status text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_customer public.customers;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  v_emp := private.require_employee(array['admin']);
  if p_status is null or p_status not in ('active', 'blocked')
     or (p_status = 'blocked' and (v_reason is null or length(v_reason) not between 3 and 300))
     or length(coalesce(v_reason, '')) > 300 then
    raise exception 'invalid_status_change';
  end if;
  select * into v_customer from public.customers c where c.id = p_customer_id for update;
  if not found then
    raise exception 'customer_not_found';
  end if;
  if v_customer.status = 'anonymized' then
    raise exception 'invalid_status_change';
  end if;
  if v_customer.status = p_status then
    raise exception 'status_unchanged';
  end if;
  update public.customers c set status = p_status where c.id = v_customer.id;
  perform private.audit(v_emp, case when p_status = 'blocked' then 'customer.blocked' else 'customer.unblocked' end,
                        'customers', v_customer.id, jsonb_build_object('reason', v_reason));
  return jsonb_build_object('status', p_status);
end $$;

-- ---------------------------------------------------------------- 3. history
create function public.admin_customer_events(p_customer_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_employee(array['admin']);
  return coalesce((
    select jsonb_agg(x.j order by x.at desc) from (
      select a.created_at as at, jsonb_build_object(
        'at', a.created_at,
        'action', a.action,
        'by', coalesce(e.display_name, 'Clientul'),
        'reason', a.metadata ->> 'reason') as j
      from public.audit_logs a
      left join public.employees e on e.id = a.actor_employee_id
      where (a.target_table = 'customers' and a.target_id = p_customer_id and a.action in ('customer.blocked', 'customer.unblocked'))
         or (a.target_table = 'loyalty_cards' and a.action = 'card.qr_rotated'
             and a.target_id in (select k.id from public.loyalty_cards k where k.customer_id = p_customer_id))
      order by a.created_at desc
      limit 50) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- 4. own status
create function public.my_customer_status() returns text
language sql stable security definer set search_path = '' as $$
  select c.status from public.customers c where c.auth_user_id = auth.uid()
$$;

-- ---------------------------------------------------------------- privileges
revoke execute on function
  public.admin_set_customer_status(uuid, text, text), public.admin_customer_events(uuid), public.my_customer_status()
from public, anon;
grant execute on function
  public.admin_set_customer_status(uuid, text, text), public.admin_customer_events(uuid), public.my_customer_status()
to authenticated, service_role;
