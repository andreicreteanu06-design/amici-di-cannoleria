-- Ledger integrity: the order of ledger rows, the source of a stamp, inactivity expiry, reversals and a paused
-- program. Rules approved for the pilot (docs/DATABASE.md, "Expiry and reversals"). Earlier migrations are
-- unchanged; no ledger row is edited or deleted. Replaced functions keep their signature and grants (CREATE OR
-- REPLACE keeps them).
--
-- 1. Order. Every ledger row gets seq, a number taken under the card lock and checked against the card's last
--    one, so for one card it follows the order rows were written. created_at is the start of the writing
--    transaction, and a transaction that started first can take the lock second. Rows written before this
--    migration are numbered from created_at; the migration stops if the ledger shows that order is wrong.
-- 2. Visits (D1). The inactivity clock runs from the last visit. A reversed operation still counts when it
--    shows the customer was at the counter: a reward (QR or code from the customer's phone) or a stamp given
--    with the QR. A reversed stamp given by phone number, of unknown source or a reversed signup bonus does
--    not. Each stamp keeps its source on its own ledger row (no phone number), so the rule does not depend on
--    audit_logs. The balance and the owner's "last visit" use the same rule (private.card_last_visit).
-- 3. A pause (D3). Only time while a program is active counts towards expiry, so a pause keeps each
--    customer's days left, and a balance that had expired before the pause stays expired. If the expiry rule
--    is changed while the program is not live, balances still valid at the restart get the new rule in full
--    from the restart, not from their last visit. program_state_changes keeps that history. A day is 24 hours
--    (86 400 s) of live time from the visit, whatever the time zone or a change to summer time.
-- 4. Reversals (D2). An operation older than the card's last expiry was already taken by that expiry. Its
--    reversal is recorded with delta 0: it is marked reversed (statistics, history) with its reason and
--    author, and the balance earned since does not change. Other reversals are unchanged.

-- ---------------------------------------------------------------- 1. order of ledger rows and source of stamps
create sequence public.stamp_transactions_seq as bigint cache 1 no cycle; -- order needs cache 1 (checked below)
revoke all on sequence public.stamp_transactions_seq from public, anon, authenticated;
alter table public.stamp_transactions add column seq bigint, add column source text;
comment on column public.stamp_transactions.seq is
  'Order in which rows were written, taken under the card lock. Use it, not created_at, to order a card''s rows.';
comment on column public.stamp_transactions.source is
  'How a stamp was given: qr, phone (award_stamp_by_phone) or unknown (no evidence). Null on other rows.';

-- Existing rows. seq follows created_at; within one transaction award_stamp writes an expiry before the stamp,
-- and the id breaks any other tie. A stamp's source comes from award_stamp's audit rows: 'stamp.award_without_qr'
-- = phone, 'stamp.award' alone = qr, neither = unknown (not written by the app). Filled by a table rewrite: no
-- UPDATE runs and the append-only trigger stays.
create table private.ledger_backfill (id uuid primary key, seq bigint not null, source text);
insert into private.ledger_backfill (id, seq, source)
select t.id,
       row_number() over (order by t.created_at, (t.type = 'expiry') desc, t.id),
       case
         when t.type <> 'earn' then null
         when exists (select 1 from public.audit_logs a where a.target_table = 'stamp_transactions'
                      and a.target_id = t.id and a.action = 'stamp.award_without_qr') then 'phone'
         when exists (select 1 from public.audit_logs a where a.target_table = 'stamp_transactions'
                      and a.target_id = t.id and a.action = 'stamp.award') then 'qr'
         else 'unknown'
       end
from public.stamp_transactions t;
create function private.ledger_backfill_seq(p_id uuid) returns bigint language sql stable set search_path = '' as
  $$ select b.seq from private.ledger_backfill b where b.id = p_id $$;
create function private.ledger_backfill_source(p_id uuid) returns text language sql stable set search_path = '' as
  $$ select b.source from private.ledger_backfill b where b.id = p_id $$;
alter table public.stamp_transactions
  alter column seq type bigint using private.ledger_backfill_seq(id),
  alter column source type text using private.ledger_backfill_source(id);
drop function private.ledger_backfill_seq(uuid), private.ledger_backfill_source(uuid);
drop table private.ledger_backfill;

-- created_at cannot show the order of two transactions that overlapped. The ledger can show when it was wrong:
-- award_stamp's expiry leaves exactly 0, a balance is never negative, and a reversal follows what it reverses.
-- Every delta was non-zero until now, so a row placed on the wrong side of an expiry always breaks the first
-- rule. Then no order is invented: the migration stops and names the cards to check.
do $$
declare
  v_cards text;
  v_count integer;
begin
  select count(*), string_agg(b.card_id::text, ', ' order by b.card_id) into v_count, v_cards
  from (
    select distinct w.card_id from (
      select t.card_id, t.type, t.seq, o.seq as reversed_seq,
             sum(t.delta) over (partition by t.card_id order by t.seq) as running
      from public.stamp_transactions t
      left join public.stamp_transactions o on o.id = t.reverses_transaction_id
    ) w
    where w.running < 0 or (w.type = 'expiry' and w.running <> 0) or w.reversed_seq > w.seq
  ) b;
  if v_count > 0 then
    raise exception 'ledger_order_unresolved'
      using detail = format('%s card(s) whose order created_at cannot rebuild: %s', v_count, v_cards);
  end if;
end $$;

alter table public.stamp_transactions alter column seq set not null;
select setval('public.stamp_transactions_seq', max(t.seq)) from public.stamp_transactions t having max(t.seq) is not null;
alter sequence public.stamp_transactions_seq owned by public.stamp_transactions.seq;
create unique index stamp_transactions_card_seq_key on public.stamp_transactions (card_id, seq);
alter table public.stamp_transactions add constraint source_only_on_stamps check (
  (type = 'earn' and source in ('qr', 'phone', 'unknown')) or (type <> 'earn' and source is null));

-- Every insert locks the card first, whoever writes it, and numbers the row while holding the lock. The ledger
-- functions already hold it (no-op then); the lock is kept until the transaction ends.
create function private.ledger_lock_and_number() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_last bigint;
begin
  perform 1 from public.loyalty_cards c where c.id = new.card_id for update;
  new.seq := nextval('public.stamp_transactions_seq');
  -- The order is checked, not assumed from the sequence: a number at or below the card's last one (a cache
  -- above 1, a sequence set back) stops the write.
  select max(t.seq) into v_last from public.stamp_transactions t where t.card_id = new.card_id;
  if new.seq <= v_last then
    raise exception 'ledger_order_violation';
  end if;
  -- A stamp written without a source (not by award_stamp or award_stamp_by_phone) has no evidence of one.
  if new.type = 'earn' and new.source is null then
    new.source := 'unknown';
  end if;
  return new;
end $$;

create trigger stamp_transactions_lock_and_number before insert on public.stamp_transactions
  for each row execute function private.ledger_lock_and_number();

-- A zero delta is allowed only on a reversal (section 4).
alter table public.stamp_transactions drop constraint stamp_transactions_delta_check;
alter table public.stamp_transactions add constraint delta_nonzero_except_reversal check (delta <> 0 or type = 'reversal');

-- ---------------------------------------------------------------- 2. visits
create function private.card_last_visit(p_card_id uuid) returns timestamptz
language sql stable security invoker set search_path = '' as $$
  select max(t.created_at) from public.stamp_transactions t
  where t.card_id = p_card_id and t.type in ('earn', 'signup_bonus', 'redemption')
    and (t.type = 'redemption' or t.source = 'qr'
         or not exists (select 1 from public.stamp_transactions x where x.reverses_transaction_id = t.id))
$$;

-- ---------------------------------------------------------------- stamps and rewards against a pause
-- An operation locks the live program FOR SHARE before the card; admin_set_program_status locks it FOR UPDATE,
-- and the two exclude each other. An operation holding the program finishes and the pause waits for it; one that
-- comes after a pause waits, finds no live program and writes nothing. Lock order: the per-employee lookup
-- lock (by phone only), then the program, the card, the reward. A pause takes the program alone; a reversal
-- takes the card, then the program's key share lock (foreign key), which a FOR SHARE holder does not block.
-- No path takes them in the opposite order, so they cannot deadlock.

-- Same as award_stamp in migration 200, except the program lock and the stamp's source.
create function private.award_stamp_from(
  p_source text,
  p_qr_token text,
  p_idempotency_key uuid,
  p_receipt_amount numeric,
  p_visit_reference text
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

  select * into v_prog from public.loyalty_programs p where p.status = 'active' for share;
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
    (card_id, program_id, type, delta, employee_id, visit_reference, receipt_amount, idempotency_key, source)
  values (v_card.id, v_prog.id, 'earn', v_delta, v_emp.id, p_visit_reference, p_receipt_amount, p_idempotency_key, p_source)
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

create or replace function public.award_stamp(
  p_qr_token text,
  p_idempotency_key uuid,
  p_receipt_amount numeric default null,
  p_visit_reference text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return private.award_stamp_from('qr', p_qr_token, p_idempotency_key, p_receipt_amount, p_visit_reference);
end $$;

-- Same as migration 1200 except that the stamp is recorded with source 'phone'.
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
    v_result := private.award_stamp_from('phone', v_token, p_idempotency_key, p_receipt_amount, null);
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

-- Same as migration 200 except the program and reward locks: a reward deactivated (or changed) before the
-- redemption reads it is refused, and a deactivation waits for a redemption that read it first.
create or replace function public.redeem_reward(p_qr_token text, p_reward_id uuid, p_idempotency_key uuid) returns jsonb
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

  select * into v_prog from public.loyalty_programs p where p.status = 'active' for share;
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
    and (r.valid_until is null or r.valid_until > now())
  for share;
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

-- ---------------------------------------------------------------- 3. pauses
-- When a program was live and with which expiry rule. One row per change of the location's live state,
-- written by the trigger below; append-only like the ledger.
create table public.program_state_changes (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  is_active    boolean not null,
  expiry_days  integer check (expiry_days > 0),
  constraint rule_only_while_active check (is_active or expiry_days is null)
);
create index program_state_changes_at_idx on public.program_state_changes (at, id);
comment on table public.program_state_changes is
  'Append-only. When a loyalty program was live (is_active) and its stamp_inactivity_expiry_days then. Expiry counts only live time.';
create trigger program_state_changes_append_only before update or delete on public.program_state_changes
  for each row execute function private.forbid_change();
revoke all on sequence public.program_state_changes_id_seq from public, anon, authenticated;
alter table public.program_state_changes enable row level security;
grant select on public.program_state_changes to authenticated;
create policy program_state_changes_read on public.program_state_changes for select to authenticated
  using ((select private.is_admin()));

create function private.record_program_state() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_active boolean;
  v_days integer;
  v_last public.program_state_changes;
begin
  select true, p.stamp_inactivity_expiry_days into v_active, v_days from public.loyalty_programs p where p.status = 'active';
  v_active := coalesce(v_active, false);
  select * into v_last from public.program_state_changes s order by s.at desc, s.id desc limit 1;
  -- Nothing to record until a program first goes live: no stamp exists before that.
  if (v_last.id is null and not v_active)
     or (v_last.is_active = v_active and v_last.expiry_days is not distinct from v_days) then
    return null;
  end if;
  -- The time the change took effect, after the program lock: later than every operation it waited for.
  insert into public.program_state_changes (at, is_active, expiry_days) values (clock_timestamp(), v_active, v_days);
  return null;
end $$;

create trigger loyalty_programs_state after insert or update of status, stamp_inactivity_expiry_days on public.loyalty_programs
  for each statement execute function private.record_program_state();

-- Starting point: the state when this migration runs. A live or paused program was live until now with its
-- rule; a paused one is paused from now on. Before the first row the timeline counts as that row's state,
-- which is how expiry worked until now.
insert into public.program_state_changes (is_active, expiry_days)
select true, p.stamp_inactivity_expiry_days from public.loyalty_programs p
where p.status in ('active', 'paused') order by (p.status = 'active') desc, p.updated_at desc limit 1;
insert into public.program_state_changes (is_active)
select false where exists (select 1 from public.program_state_changes)
  and not exists (select 1 from public.loyalty_programs p where p.status = 'active');

-- Whether a balance last visited at p_last_visit has expired by now: only live time counts, a pause keeps the
-- days left, and a changed rule starts in full when the program is live again.
create function private.inactivity_expired(p_last_visit timestamptz) returns boolean
language plpgsql stable security invoker set search_path = '' as $$
declare
  s record;
  v_seen boolean := false;
  v_days integer;
  v_left numeric; -- seconds of live time left; null = the rule never expires
  v_used numeric;
begin
  if p_last_visit is null then
    return false;
  end if;
  for s in
    select case when row_number() over w = 1 then '-infinity'::timestamptz else c.at end as from_at,
           coalesce(lead(c.at) over w, 'infinity'::timestamptz) as to_at, c.is_active, c.expiry_days
    from public.program_state_changes c
    window w as (order by c.at, c.id)
    order by c.at, c.id
  loop
    continue when not s.is_active or s.to_at <= p_last_visit;
    if not v_seen or s.expiry_days is distinct from v_days then
      v_left := s.expiry_days * 86400.0;
    end if;
    v_seen := true;
    v_days := s.expiry_days;
    v_used := extract(epoch from least(s.to_at, now()) - greatest(s.from_at, p_last_visit));
    continue when v_left is null or v_used <= 0;
    if v_used > v_left then
      return true;
    end if;
    v_left := v_left - v_used;
  end loop;
  return false;
end $$;

-- New functions are executable by PUBLIC by default. The triggers run as their owner, nobody calls them.
-- calculate_stamp_balance runs with the caller's rights, so these two do too; they read only what the caller may.
revoke execute on function private.ledger_lock_and_number(), private.record_program_state(),
  private.card_last_visit(uuid), private.inactivity_expired(timestamptz),
  private.award_stamp_from(text, text, uuid, numeric, text) from public, anon, authenticated;
grant execute on function private.card_last_visit(uuid), private.inactivity_expired(timestamptz) to authenticated;

-- Same as migration 200 except the last visit (section 2) and the live time (section 3).
create or replace function public.calculate_stamp_balance(p_card_id uuid) returns integer
language sql stable security invoker set search_path = '' as $$
  select case when l.raw > 0 and private.inactivity_expired(private.card_last_visit(p_card_id)) then 0 else l.raw end
  from (select coalesce(sum(t.delta), 0)::integer as raw from public.stamp_transactions t where t.card_id = p_card_id) l
$$;

-- Same as migration 900 except that last_visit_at is the card's last visit (section 2).
create or replace function public.admin_list_customers(p_search text, p_status text, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_term text := btrim(coalesce(p_search, ''));
  v_digits text := regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
  v_like text;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
begin
  perform private.require_employee(array['admin']);
  if length(v_term) > 100 or (p_status is not null and p_status not in ('active', 'blocked', 'anonymized')) then
    raise exception 'invalid_filter';
  end if;
  v_like := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return (
    with matches as (
      select c.* from public.customers c
      where (p_status is null or c.status = p_status)
        and (v_term = '' or c.full_name ilike v_like
             or (length(v_digits) >= 3 and replace(c.phone_e164, '+', '') like '%' || v_digits || '%')
             -- a Romanian number typed as 07… is stored as +407…
             or (length(v_digits) >= 3 and v_digits like '0%' and replace(c.phone_e164, '+', '') like '40' || substr(v_digits, 2) || '%'))
    ), page as (
      select m.*, k.id as card_id, k.status as card_status
      from matches m left join public.loyalty_cards k on k.customer_id = m.id and k.status = 'active'
      order by m.created_at desc, m.id
      limit v_limit offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from matches),
      'rows', coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'full_name', p.full_name, 'phone', p.phone_e164, 'status', p.status, 'created_at', p.created_at,
        'card_status', p.card_status,
        'balance', case when p.card_id is null then null else public.calculate_stamp_balance(p.card_id) end,
        'last_visit_at', (select max(private.card_last_visit(k.id)) from public.loyalty_cards k where k.customer_id = p.id)
      ) order by p.created_at desc, p.id), '[]'::jsonb))
    from page p
  );
end $$;

-- ---------------------------------------------------------------- 4. reversals
-- Same as migration 200 except the delta 0 for an operation an expiry already took, and balance_effect in
-- the answer and the audit row. Checked after the card lock and the idempotency replay, so a retry of a
-- reversal made before the expiry still returns that reversal. A balance that expired with no visit since has
-- no expiry row yet: it is recorded first, as award_stamp does, so the reversal gets delta 0 like any other.
create or replace function public.reverse_stamp_transaction(p_transaction_id uuid, p_reason text, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_orig public.stamp_transactions;
  v_existing public.stamp_transactions;
  v_raw integer;
  v_delta integer;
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
      'duplicate', true,
      'balance_effect', v_existing.delta <> 0
    );
  end if;

  if v_orig.type not in ('earn', 'signup_bonus', 'redemption') then
    raise exception 'not_reversible';
  end if;
  if exists (select 1 from public.stamp_transactions t where t.reverses_transaction_id = v_orig.id) then
    raise exception 'already_reversed';
  end if;

  select coalesce(sum(t.delta), 0) into v_raw from public.stamp_transactions t where t.card_id = v_orig.card_id;
  if v_raw > 0 and public.calculate_stamp_balance(v_orig.card_id) = 0 then
    insert into public.stamp_transactions (card_id, program_id, type, delta, reason)
    values (v_orig.card_id, v_orig.program_id, 'expiry', -v_raw, 'inactivity');
    v_raw := 0;
  end if;

  if exists (select 1 from public.stamp_transactions t
             where t.card_id = v_orig.card_id and t.type = 'expiry' and t.seq > v_orig.seq) then
    v_delta := 0;
  else
    v_delta := -v_orig.delta;
    if v_raw + v_delta < 0 then
      raise exception 'balance_would_be_negative';
    end if;
  end if;

  insert into public.stamp_transactions
    (card_id, program_id, type, delta, employee_id, reason, reverses_transaction_id, idempotency_key)
  values (v_orig.card_id, v_orig.program_id, 'reversal', v_delta, v_emp.id, btrim(p_reason), v_orig.id, p_idempotency_key)
  returning id into v_tx_id;

  perform private.audit(v_emp, 'stamp.reverse', 'stamp_transactions', v_tx_id,
    jsonb_build_object('reverses', v_orig.id, 'delta', v_delta, 'reason', btrim(p_reason), 'balance_effect', v_delta <> 0));

  return jsonb_build_object(
    'transaction_id', v_tx_id,
    'balance', public.calculate_stamp_balance(v_orig.card_id),
    'duplicate', false,
    'balance_effect', v_delta <> 0
  );
end $$;

-- ---------------------------------------------------------------- 5. lists in ledger order
-- Same as migration 1100 except: rows in seq order, and before_expiry (a later expiry took this operation, or
-- the card's balance has expired and the reversal will record that expiry, so reversing it changes no balance).
create or replace function public.admin_customer_detail(p_customer_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_customer public.customers;
  v_card public.loyalty_cards;
  v_expired boolean;
begin
  v_emp := private.require_employee(array['admin']);
  select * into v_customer from public.customers c where c.id = p_customer_id;
  if not found then
    raise exception 'customer_not_found';
  end if;
  select * into v_card from public.loyalty_cards k where k.customer_id = v_customer.id
  order by (k.status = 'active') desc, k.created_at desc limit 1;
  perform private.audit(v_emp, 'customer.viewed', 'customers', v_customer.id, '{}'::jsonb);
  select coalesce(sum(t.delta), 0) > 0 and public.calculate_stamp_balance(v_card.id) = 0 into v_expired
  from public.stamp_transactions t where t.card_id = v_card.id;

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
      select jsonb_agg(x.j order by x.seq desc) from (
        select t.seq, jsonb_build_object(
          'id', t.id,
          'at', t.created_at, 'type', t.type, 'delta', t.delta, 'reason', t.reason,
          'employee', e.display_name, 'reward', r.name,
          'reversed', exists (select 1 from public.stamp_transactions y where y.reverses_transaction_id = t.id),
          'before_expiry', (t.card_id = v_card.id and v_expired)
                           or exists (select 1 from public.stamp_transactions y
                                      where y.card_id = t.card_id and y.type = 'expiry' and y.seq > t.seq)) as j
        from public.stamp_transactions t
        join public.loyalty_cards k on k.id = t.card_id
        left join public.employees e on e.id = t.employee_id
        left join public.reward_redemptions rr on rr.stamp_transaction_id = t.id
        left join public.rewards r on r.id = rr.reward_id
        where k.customer_id = v_customer.id
        order by t.seq desc limit 100) x), '[]'::jsonb)
  );
end $$;

-- Same as migration 600 except the seq order.
create or replace function public.get_my_card() returns jsonb
language sql stable security definer set search_path = '' as $$
  with card as (
    select c.id, c.qr_token, c.created_at from public.loyalty_cards c
    where c.customer_id = private.current_customer_id() and c.status = 'active'
  ),
  recent as (
    select t.id, t.type, t.delta, t.created_at, t.seq from public.stamp_transactions t
    where t.card_id = (select id from card)
    order by t.seq desc limit 10
  )
  select jsonb_build_object(
    'card', (select jsonb_build_object('id', id, 'qr_token', qr_token, 'created_at', created_at) from card),
    'balance', coalesce((select public.calculate_stamp_balance(id) from card), 0),
    'transactions', coalesce(
      (select jsonb_agg(jsonb_build_object('id', id, 'type', type, 'delta', delta, 'created_at', created_at)
                        order by seq desc) from recent),
      '[]'::jsonb)
  )
$$;

-- Same as migration 800 except the seq order, and without_qr read from the stamp's own source.
create or replace function public.staff_recent_operations(p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_employee(array['admin', 'staff']);
  return (
  select coalesce(jsonb_agg(op order by seq desc), '[]'::jsonb)
  from (
    select t.seq, jsonb_build_object(
      'at', t.created_at,
      'type', t.type,
      'delta', t.delta,
      'customer', private.customer_label(cu.full_name),
      'employee', e.display_name,
      'reward', r.name,
      'reversed', exists (select 1 from public.stamp_transactions x where x.reverses_transaction_id = t.id),
      'without_qr', coalesce(t.source = 'phone', false)
    ) as op
    from public.stamp_transactions t
    join public.loyalty_cards k on k.id = t.card_id
    join public.customers cu on cu.id = k.customer_id
    left join public.employees e on e.id = t.employee_id
    left join public.reward_redemptions rr on rr.stamp_transaction_id = t.id
    left join public.rewards r on r.id = rr.reward_id
    where t.type in ('earn', 'redemption', 'reversal')
    order by t.seq desc
    limit least(greatest(coalesce(p_limit, 30), 1), 100)
  ) s);
end $$;
