-- Phase 6: database API for the owner dashboard (/admin). Earlier migrations are unchanged.
--
-- Until now no API role could write configuration (migration 300). These SECURITY DEFINER
-- functions are the only write path for the owner; each one checks an ACTIVE admin in the
-- database (private.require_employee), locks what it changes and leaves an audit trail
-- (the existing row-change triggers on loyalty_programs, rewards and employees, plus explicit
-- entries for approvals, provisioning and customer profile views).
--
-- Commercial rules are entered by the owner; nothing here chooses a value. Rules and rewards
-- change only while the program is a draft: a live program goes pause -> back to draft
-- (approval cleared) -> edit -> approve and activate again. The table constraints and the
-- reward trigger from migration 100 still guard activation.
--
-- Read functions return only what the dashboard shows: no QR tokens, no idempotency keys.

-- ---------------------------------------------------------------- helpers
-- The program the dashboard manages: the live one (active or paused), else the newest draft.
create function private.current_program() returns public.loyalty_programs
language sql stable security definer set search_path = '' as $$
  select * from public.loyalty_programs p
  order by (p.status in ('active', 'paused')) desc, p.created_at desc
  limit 1
$$;

-- A Europe/Bucharest calendar day as a UTC range start.
create function private.local_day_start(p_day date) returns timestamptz
language sql immutable set search_path = '' as $$
  select p_day::timestamp at time zone 'Europe/Bucharest'
$$;

-- Earn and signup-bonus rows that were not reversed later (a reversal is its own row).
create function private.counted_stamps(p_from timestamptz, p_to timestamptz)
returns table (card_id uuid, employee_id uuid, delta integer, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.card_id, t.employee_id, t.delta, t.created_at
  from public.stamp_transactions t
  where t.type in ('earn', 'signup_bonus') and t.created_at >= p_from and t.created_at < p_to
    and not exists (select 1 from public.stamp_transactions x where x.reverses_transaction_id = t.id)
$$;

create function private.counted_redemptions(p_from timestamptz, p_to timestamptz)
returns table (card_id uuid, employee_id uuid, reward_id uuid, redeemed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.card_id, r.employee_id, r.reward_id, r.redeemed_at
  from public.reward_redemptions r
  where r.redeemed_at >= p_from and r.redeemed_at < p_to
    and not exists (select 1 from public.stamp_transactions x where x.reverses_transaction_id = r.stamp_transaction_id)
$$;

create function private.program_json(p public.loyalty_programs) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p.id is null then null else jsonb_build_object(
    'id', p.id, 'name', p.name, 'status', p.status,
    'stamp_threshold', p.stamp_threshold,
    'min_receipt_amount', p.min_receipt_amount,
    'stamp_inactivity_expiry_days', p.stamp_inactivity_expiry_days,
    'min_minutes_between_stamps', p.min_minutes_between_stamps,
    'signup_bonus_stamps', case when p.signup_bonus_enabled then p.signup_bonus_stamps end,
    'approved_by', (select e.display_name from public.employees e where e.id = p.approved_by),
    'approved_at', p.approved_at, 'updated_at', p.updated_at,
    'active_rewards', (select count(*) from public.rewards r where r.program_id = p.id and r.is_active)
  ) end
$$;

-- ---------------------------------------------------------------- program
-- Saves the draft rules. NULL = rule not used (min receipt, expiry, minutes, signup bonus);
-- the threshold may stay NULL while drafting but is required to activate.
-- Bounds below are input sanity limits, not commercial rules.
create function public.admin_save_program(
  p_name text,
  p_stamp_threshold integer,
  p_min_receipt_amount numeric,
  p_expiry_days integer,
  p_min_minutes integer,
  p_signup_bonus_stamps integer,
  p_expected_updated_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_prog public.loyalty_programs;
begin
  v_emp := private.require_employee(array['admin']);
  if p_name is null or length(btrim(p_name)) not between 1 and 100
     or (p_stamp_threshold is not null and p_stamp_threshold not between 1 and 100)
     or (p_min_receipt_amount is not null and p_min_receipt_amount not between 0 and 100000)
     or (p_expiry_days is not null and p_expiry_days not between 1 and 3650)
     or (p_min_minutes is not null and p_min_minutes not between 1 and 1440)
     or (p_signup_bonus_stamps is not null and p_signup_bonus_stamps not between 1 and 100) then
    raise exception 'invalid_program';
  end if;
  if p_signup_bonus_stamps is not null and p_stamp_threshold is not null and p_signup_bonus_stamps >= p_stamp_threshold then
    raise exception 'signup_bonus_too_large';  -- a bonus that fills the card is not a stamp card
  end if;

  v_prog := private.current_program();
  if v_prog.id is null then
    insert into public.loyalty_programs (name) values (btrim(p_name)) returning * into v_prog;
  else
    select * into v_prog from public.loyalty_programs p where p.id = v_prog.id for update;
    if v_prog.status <> 'draft' then
      raise exception 'program_not_draft';
    end if;
    if p_expected_updated_at is not null and v_prog.updated_at <> p_expected_updated_at then
      raise exception 'stale_program';
    end if;
  end if;

  update public.loyalty_programs p set
    name = btrim(p_name),
    stamp_threshold = p_stamp_threshold,
    min_receipt_amount = p_min_receipt_amount,
    stamp_inactivity_expiry_days = p_expiry_days,
    min_minutes_between_stamps = p_min_minutes,
    signup_bonus_enabled = p_signup_bonus_stamps is not null,
    signup_bonus_stamps = coalesce(p_signup_bonus_stamps, 0)
  where p.id = v_prog.id
  returning * into v_prog;
  return private.program_json(v_prog);
end $$;

-- approve_and_activate (draft -> active, records the approver), pause (active -> paused),
-- resume (paused -> active), to_draft (paused -> draft, approval cleared so rules can change).
create function public.admin_set_program_status(p_action text, p_expected_updated_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_prog public.loyalty_programs;
begin
  v_emp := private.require_employee(array['admin']);
  v_prog := private.current_program();
  if v_prog.id is null then
    raise exception 'program_missing';
  end if;
  select * into v_prog from public.loyalty_programs p where p.id = v_prog.id for update;
  if p_expected_updated_at is null or v_prog.updated_at <> p_expected_updated_at then
    raise exception 'stale_program';
  end if;

  if p_action = 'approve_and_activate' and v_prog.status = 'draft' then
    if v_prog.stamp_threshold is null then
      raise exception 'program_needs_threshold';
    end if;
    if not exists (select 1 from public.rewards r where r.program_id = v_prog.id and r.is_active) then
      raise exception 'program_needs_reward';
    end if;
    if exists (select 1 from public.loyalty_programs p where p.status = 'active' and p.id <> v_prog.id) then
      raise exception 'another_program_active';
    end if;
    update public.loyalty_programs p set status = 'active', approved_by = v_emp.id, approved_at = now()
    where p.id = v_prog.id returning * into v_prog;
    perform private.audit(v_emp, 'program.approved', 'loyalty_programs', v_prog.id, private.program_json(v_prog));
  elsif p_action = 'pause' and v_prog.status = 'active' then
    update public.loyalty_programs p set status = 'paused' where p.id = v_prog.id returning * into v_prog;
  elsif p_action = 'resume' and v_prog.status = 'paused' then
    if not exists (select 1 from public.rewards r where r.program_id = v_prog.id and r.is_active) then
      raise exception 'program_needs_reward';
    end if;
    update public.loyalty_programs p set status = 'active' where p.id = v_prog.id returning * into v_prog;
  elsif p_action = 'to_draft' and v_prog.status = 'paused' then
    update public.loyalty_programs p set status = 'draft', approved_by = null, approved_at = null
    where p.id = v_prog.id returning * into v_prog;
  else
    raise exception 'invalid_transition';
  end if;
  return private.program_json(v_prog);
end $$;

create function public.admin_get_program() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_employee(array['admin']);
  return private.program_json(private.current_program());
end $$;

-- ---------------------------------------------------------------- rewards
-- Rewards are commercial terms: they are created and edited only while the program is a draft.
-- A reward that was already redeemed keeps its name and cost (history stays true); make a new one.
create function public.admin_save_reward(
  p_reward_id uuid,
  p_name text,
  p_description text,
  p_required_stamps integer,
  p_valid_from timestamptz,
  p_valid_until timestamptz
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_prog public.loyalty_programs;
  v_reward public.rewards;
begin
  v_emp := private.require_employee(array['admin']);
  if p_name is null or length(btrim(p_name)) not between 1 and 100
     or length(coalesce(p_description, '')) > 300
     or p_required_stamps is null or p_required_stamps not between 1 and 1000
     or (p_valid_from is not null and p_valid_until is not null and p_valid_until <= p_valid_from) then
    raise exception 'invalid_reward';
  end if;

  v_prog := private.current_program();
  if v_prog.id is null then
    raise exception 'program_missing';
  end if;
  select * into v_prog from public.loyalty_programs p where p.id = v_prog.id for update;
  if v_prog.status <> 'draft' then
    raise exception 'program_not_draft';
  end if;

  if p_reward_id is null then
    insert into public.rewards (program_id, name, description, required_stamps, valid_from, valid_until)
    values (v_prog.id, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''), p_required_stamps, p_valid_from, p_valid_until)
    returning * into v_reward;
    return v_reward.id;
  end if;

  select * into v_reward from public.rewards r where r.id = p_reward_id and r.program_id = v_prog.id for update;
  if not found then
    raise exception 'reward_not_found';
  end if;
  if exists (select 1 from public.reward_redemptions rr where rr.reward_id = v_reward.id)
     and (btrim(p_name) <> v_reward.name or p_required_stamps <> v_reward.required_stamps) then
    raise exception 'reward_redeemed_locked';
  end if;
  update public.rewards r set
    name = btrim(p_name),
    description = nullif(btrim(coalesce(p_description, '')), ''),
    required_stamps = p_required_stamps,
    valid_from = p_valid_from,
    valid_until = p_valid_until
  where r.id = v_reward.id;
  return v_reward.id;
end $$;

-- Deactivation is allowed at any time (a reward can run out), except the last active reward of
-- a live program. Activation is a commercial change, so it needs a draft program.
create function public.admin_set_reward_active(p_reward_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_prog public.loyalty_programs;
  v_reward public.rewards;
begin
  v_emp := private.require_employee(array['admin']);
  select * into v_reward from public.rewards r where r.id = p_reward_id;
  if not found or p_active is null then
    raise exception 'reward_not_found';
  end if;
  select * into v_prog from public.loyalty_programs p where p.id = v_reward.program_id for update;
  if p_active and v_prog.status <> 'draft' then
    raise exception 'program_not_draft';
  end if;
  if not p_active and v_prog.status in ('active', 'paused') and v_reward.is_active
     and not exists (select 1 from public.rewards r where r.program_id = v_prog.id and r.is_active and r.id <> v_reward.id) then
    raise exception 'last_active_reward';
  end if;
  update public.rewards r set is_active = p_active where r.id = v_reward.id;
end $$;

create function public.admin_list_rewards() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_prog public.loyalty_programs;
begin
  perform private.require_employee(array['admin']);
  v_prog := private.current_program();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'description', r.description, 'required_stamps', r.required_stamps,
      'is_active', r.is_active, 'valid_from', r.valid_from, 'valid_until', r.valid_until, 'created_at', r.created_at,
      'redemptions', (select count(*) from private.counted_redemptions('-infinity', 'infinity') c where c.reward_id = r.id),
      'last_redeemed_at', (select max(c.redeemed_at) from private.counted_redemptions('-infinity', 'infinity') c where c.reward_id = r.id)
    ) order by r.is_active desc, r.required_stamps, r.name)
    from public.rewards r where r.program_id = v_prog.id), '[]'::jsonb);
end $$;

-- Redemption log: when, who received it (name + initial), who gave it, and the cost recorded in
-- the ledger at that moment (the reward's current cost may differ if it was a new reward).
create function public.admin_list_redemptions(p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_employee(array['admin']);
  return coalesce((
    select jsonb_agg(x.j order by x.at desc) from (
      select rr.redeemed_at as at, jsonb_build_object(
        'at', rr.redeemed_at,
        'reference', rr.redemption_reference,
        'reward', r.name,
        'cost', -t.delta,
        'customer', private.customer_label(c.full_name),
        'employee', e.display_name,
        'reversed', exists (select 1 from public.stamp_transactions y where y.reverses_transaction_id = t.id)) as j
      from public.reward_redemptions rr
      join public.stamp_transactions t on t.id = rr.stamp_transaction_id
      join public.rewards r on r.id = rr.reward_id
      join public.loyalty_cards k on k.id = rr.card_id
      join public.customers c on c.id = k.customer_id
      join public.employees e on e.id = rr.employee_id
      order by rr.redeemed_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- employees
create function public.admin_list_employees() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_employee(array['admin']);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'display_name', e.display_name, 'role', e.role, 'status', e.status, 'created_at', e.created_at,
      'email', u.email,
      'stamps', (select count(*) from public.stamp_transactions t where t.employee_id = e.id and t.type = 'earn'),
      'redemptions', (select count(*) from public.reward_redemptions r where r.employee_id = e.id),
      'last_operation_at', (select max(t.created_at) from public.stamp_transactions t where t.employee_id = e.id)
    ) order by e.status, e.role, e.display_name)
    from public.employees e left join auth.users u on u.id = e.auth_user_id), '[]'::jsonb);
end $$;

-- Links an Auth account the owner created in Supabase (Authentication -> Add user, email +
-- password) to an employee role. Phone-only accounts and customer accounts are refused by the
-- migration 700 trigger; the sign-up hook blocks public email sign-ups, so an email account
-- exists only if someone with project access created it.
create function public.admin_provision_employee(p_email text, p_display_name text, p_role text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_user_id uuid;
  v_new_id uuid;
begin
  v_emp := private.require_employee(array['admin']);
  if p_email is null or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     or p_display_name is null or length(btrim(p_display_name)) not between 1 and 100
     or p_role is null or p_role not in ('admin', 'staff') then
    raise exception 'invalid_employee';
  end if;
  select u.id into v_user_id from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_user_id is null then
    raise exception 'auth_user_not_found';
  end if;
  if exists (select 1 from public.employees e where e.auth_user_id = v_user_id) then
    raise exception 'already_employee';
  end if;
  insert into public.employees (auth_user_id, display_name, role)
  values (v_user_id, btrim(p_display_name), p_role) returning id into v_new_id;
  perform private.audit(v_emp, 'employee.provisioned', 'employees', v_new_id, jsonb_build_object('role', p_role));
  return v_new_id;
end $$;

-- Disabling takes effect on the next request (every page and function rechecks status).
-- The owner cannot disable themself, so at least one active admin always remains.
create function public.admin_set_employee_status(p_employee_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_target public.employees;
begin
  v_emp := private.require_employee(array['admin']);
  if p_status is null or p_status not in ('active', 'disabled') then
    raise exception 'invalid_employee';
  end if;
  -- Two owners disabling each other at the same moment: lock every admin row, then recheck the
  -- caller, who may have been disabled while this call waited for the lock.
  perform 1 from public.employees e where e.role = 'admin' for update;
  if not exists (select 1 from public.employees e where e.id = v_emp.id and e.status = 'active') then
    raise exception 'not_authorized' using errcode = 'insufficient_privilege';
  end if;
  select * into v_target from public.employees e where e.id = p_employee_id for update;
  if not found then
    raise exception 'employee_not_found';
  end if;
  if p_status = 'disabled' and v_target.id = v_emp.id then
    raise exception 'cannot_disable_self';
  end if;
  update public.employees e set status = p_status where e.id = v_target.id;
end $$;

-- ---------------------------------------------------------------- customers
create function public.admin_list_customers(p_search text, p_status text, p_limit integer, p_offset integer) returns jsonb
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
        'last_visit_at', (select max(t.created_at) from public.stamp_transactions t
                          join public.loyalty_cards k on k.id = t.card_id
                          where k.customer_id = p.id and t.type in ('earn', 'redemption'))
      ) order by p.created_at desc, p.id), '[]'::jsonb))
    from page p
  );
end $$;

-- One customer's profile for the owner. Viewing is audited (access to personal data).
create function public.admin_customer_detail(p_customer_id uuid) returns jsonb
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

-- ---------------------------------------------------------------- overview and analytics
-- Definitions (shown in the dashboard):
--   stamps    = stamps given at visits and as signup bonus, minus those later reversed
--   redemptions = rewards handed out, minus those later reversed
--   active customers = customers with at least one counted visit stamp in the period
create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_since timestamptz := now() - interval '30 days';
begin
  perform private.require_employee(array['admin']);
  return jsonb_build_object(
    'program', private.program_json(private.current_program()),
    'customers_total', (select count(*) from public.customers c where c.status = 'active'),
    'customers_new_30d', (select count(*) from public.customers c where c.status = 'active' and c.created_at >= v_since),
    'customers_active_30d', (select count(distinct k.customer_id) from private.counted_stamps(v_since, 'infinity') s
                              join public.loyalty_cards k on k.id = s.card_id where s.employee_id is not null),
    'stamps_total', (select coalesce(sum(s.delta), 0) from private.counted_stamps('-infinity', 'infinity') s),
    'stamps_30d', (select coalesce(sum(s.delta), 0) from private.counted_stamps(v_since, 'infinity') s),
    'redemptions_total', (select count(*) from private.counted_redemptions('-infinity', 'infinity')),
    'redemptions_30d', (select count(*) from private.counted_redemptions(v_since, 'infinity')),
    'first_activity_at', (select min(t.created_at) from public.stamp_transactions t)
  );
end $$;

-- Daily series for a Europe/Bucharest date range (inclusive, at most 366 days).
create function public.admin_analytics(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_start timestamptz;
  v_end timestamptz;
begin
  perform private.require_employee(array['admin']);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_range';
  end if;
  v_start := private.local_day_start(p_from);
  v_end := private.local_day_start(p_to + 1);

  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'registrations', (select count(*) from public.customers c
                          where c.created_at >= private.local_day_start(d.day) and c.created_at < private.local_day_start(d.day + 1)),
        'stamps', (select coalesce(sum(s.delta), 0) from private.counted_stamps(private.local_day_start(d.day), private.local_day_start(d.day + 1)) s),
        'redemptions', (select count(*) from private.counted_redemptions(private.local_day_start(d.day), private.local_day_start(d.day + 1))),
        'active_customers', (select count(distinct k.customer_id)
                             from private.counted_stamps(private.local_day_start(d.day), private.local_day_start(d.day + 1)) s
                             join public.loyalty_cards k on k.id = s.card_id where s.employee_id is not null)
      ) order by d.day)
      from (select generate_series(p_from, p_to, interval '1 day')::date as day) d),
    'totals', jsonb_build_object(
      'registrations', (select count(*) from public.customers c where c.created_at >= v_start and c.created_at < v_end),
      'stamps', (select coalesce(sum(s.delta), 0) from private.counted_stamps(v_start, v_end) s),
      'redemptions', (select count(*) from private.counted_redemptions(v_start, v_end)),
      'active_customers', (select count(distinct k.customer_id) from private.counted_stamps(v_start, v_end) s
                           join public.loyalty_cards k on k.id = s.card_id where s.employee_id is not null)),
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object('name', e.display_name, 'stamps', x.stamps, 'redemptions', x.redemptions)
                       order by x.stamps + x.redemptions desc, e.display_name)
      from (
        select emp_id, sum(stamps)::int as stamps, sum(redemptions)::int as redemptions from (
          select s.employee_id as emp_id, count(*) as stamps, 0 as redemptions
          from private.counted_stamps(v_start, v_end) s where s.employee_id is not null group by s.employee_id
          union all
          select r.employee_id, 0, count(*) from private.counted_redemptions(v_start, v_end) r group by r.employee_id
        ) u group by emp_id
      ) x join public.employees e on e.id = x.emp_id), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------- privileges
revoke execute on function
  private.current_program(), private.local_day_start(date),
  private.counted_stamps(timestamptz, timestamptz), private.counted_redemptions(timestamptz, timestamptz),
  private.program_json(public.loyalty_programs)
from public, anon, authenticated;
revoke execute on function
  public.admin_save_program(text, integer, numeric, integer, integer, integer, timestamptz),
  public.admin_set_program_status(text, timestamptz),
  public.admin_get_program(),
  public.admin_save_reward(uuid, text, text, integer, timestamptz, timestamptz),
  public.admin_set_reward_active(uuid, boolean),
  public.admin_list_rewards(),
  public.admin_list_redemptions(integer),
  public.admin_list_employees(),
  public.admin_provision_employee(text, text, text),
  public.admin_set_employee_status(uuid, text),
  public.admin_list_customers(text, text, integer, integer),
  public.admin_customer_detail(uuid),
  public.admin_overview(),
  public.admin_analytics(date, date)
from public, anon;
grant execute on function
  public.admin_save_program(text, integer, numeric, integer, integer, integer, timestamptz),
  public.admin_set_program_status(text, timestamptz),
  public.admin_get_program(),
  public.admin_save_reward(uuid, text, text, integer, timestamptz, timestamptz),
  public.admin_set_reward_active(uuid, boolean),
  public.admin_list_rewards(),
  public.admin_list_redemptions(integer),
  public.admin_list_employees(),
  public.admin_provision_employee(text, text, text),
  public.admin_set_employee_status(uuid, text),
  public.admin_list_customers(text, text, integer, integer),
  public.admin_customer_detail(uuid),
  public.admin_overview(),
  public.admin_analytics(date, date)
to authenticated, service_role;
