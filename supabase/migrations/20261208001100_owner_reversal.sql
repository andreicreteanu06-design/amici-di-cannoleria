-- Phase 8B.7: the owner reverses a stamp or a reward from the customer profile (/admin/clienti/[id]).
-- reverse_stamp_transaction (migration 200) is unchanged: owner only, reason required, idempotency key,
-- no reversal of a reversal or an expiry, no negative balance, one reversal per row, audited.
-- The screen needs each ledger row's id to call it, so admin_customer_detail now returns it.
-- Same signature, same owner-only check (private.require_employee(['admin'])), same grants
-- (CREATE OR REPLACE keeps them); the only change is the 'id' field of each transaction.
-- No table, policy or grant changes; the ledger stays append-only.

create or replace function public.admin_customer_detail(p_customer_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_customer public.customers;
  v_card public.loyalty_cards;
begin
  v_emp := private.require_employee(array['admin']);
  select * into v_customer from public.customers c where c.id = p_customer_id;
  if not found then
    raise exception 'customer_not_found';
  end if;
  select * into v_card from public.loyalty_cards k where k.customer_id = v_customer.id
  order by (k.status = 'active') desc, k.created_at desc limit 1;
  perform private.audit(v_emp, 'customer.viewed', 'customers', v_customer.id, '{}'::jsonb);

  return jsonb_build_object(
    'customer', jsonb_build_object('id', v_customer.id, 'full_name', v_customer.full_name, 'phone', v_customer.phone_e164,
                                   'email', v_customer.email, 'status', v_customer.status, 'created_at', v_customer.created_at),
    'card', case when v_card.id is null then null else jsonb_build_object(
      'number', upper(left(replace(v_card.id::text, '-', ''), 8)), 'status', v_card.status, 'created_at', v_card.created_at,
      'balance', public.calculate_stamp_balance(v_card.id)) end,
    'marketing', (select jsonb_build_object('status', c.status, 'text_version', c.text_version, 'at', c.created_at)
                  from public.consents c where c.customer_id = v_customer.id and c.purpose = 'marketing'
                  order by c.created_at desc limit 1),
    'transactions', coalesce((
      select jsonb_agg(x.j order by x.at desc) from (
        select t.created_at as at, jsonb_build_object(
          'id', t.id,
          'at', t.created_at, 'type', t.type, 'delta', t.delta, 'reason', t.reason,
          'employee', e.display_name, 'reward', r.name,
          'reversed', exists (select 1 from public.stamp_transactions y where y.reverses_transaction_id = t.id)) as j
        from public.stamp_transactions t
        join public.loyalty_cards k on k.id = t.card_id
        left join public.employees e on e.id = t.employee_id
        left join public.reward_redemptions rr on rr.stamp_transaction_id = t.id
        left join public.rewards r on r.id = rr.reward_id
        where k.customer_id = v_customer.id
        order by t.created_at desc limit 100) x), '[]'::jsonb)
  );
end $$;
