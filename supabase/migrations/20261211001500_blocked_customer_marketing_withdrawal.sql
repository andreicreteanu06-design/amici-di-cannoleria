-- MEDIUM-04B: a blocked customer can withdraw marketing consent with their own session, and every function
-- that writes a customer's consents now holds that customer's row lock first. Earlier migrations are unchanged;
-- private.current_customer_id(), RLS policies and table grants are not touched.
-- 1. withdraw_my_marketing_consent(): withdrawal only, for the signed-in customer (auth.uid()), active or
--    blocked, never anonymized. No parameters, so it can neither grant nor name another customer. Recorded as
--    collection_method 'customer_self_service' (the column only checks the format), whatever the status: a
--    customer unblocked while the suspended-card page is open can still withdraw from it.
-- 2. my_marketing_consent(): the signed-in customer's current marketing choice as one boolean, nothing else.
-- 3. set_marketing_consent: same as migration 600, except the row lock also requires status 'active' and the
--    consent row is stamped with clock_timestamp() after it. The status was read before the lock: a call that
--    waited for the owner's block then wrote for a blocked customer. now() is the request start: a withdrawal
--    that waited for a grant's lock was written "before" that grant and the grant stayed the current choice.
-- 4. register_customer: same as migration 600, except an already linked customer's row is locked before its
--    status and current marketing choice are read (it read both without a lock: a re-registration could add a
--    second identical row, or grant marketing to a customer the owner was blocking), and consent rows are
--    stamped with clock_timestamp() once the row is held.
-- Consent order is "latest created_at wins", so every writer of a customer's consents must take the customer
-- row lock first and stamp rows with clock_timestamp() after it.

-- ---------------------------------------------------------------- 1. withdrawal
create function public.withdraw_my_marketing_consent() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_customer public.customers;
  v_granted boolean;
begin
  -- The lock serializes with set_marketing_consent, register_customer and the owner's block / unblock.
  select * into v_customer from public.customers c where c.auth_user_id = v_uid for update;
  if not found or v_customer.status not in ('active', 'blocked') then
    raise exception 'not_a_customer' using errcode = 'insufficient_privilege';
  end if;

  select k.status = 'granted' into v_granted from public.consents k
  where k.customer_id = v_customer.id and k.purpose = 'marketing'
  order by k.created_at desc, k.id desc limit 1;

  if coalesce(v_granted, false) then
    -- The current text version, read here: a text update never blocks a withdrawal.
    insert into public.consents (customer_id, purpose, text_version, status, collection_method, created_at)
    select v_customer.id, 'marketing', v.version, 'revoked', 'customer_self_service', clock_timestamp()
    from private.consent_text_versions v where v.purpose = 'marketing';
    insert into public.audit_logs (actor_auth_user_id, action, target_table, target_id, metadata)
    values (v_uid, 'consent.marketing', 'customers', v_customer.id,
            jsonb_build_object('granted', false, 'customer_status', v_customer.status));
  end if;

  return jsonb_build_object('marketing', false, 'changed', coalesce(v_granted, false));
end $$;

-- ---------------------------------------------------------------- 2. current choice
-- NULL for anyone without an active or blocked customer profile (staff, owner, anonymized).
create function public.my_marketing_consent() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select k.status = 'granted' from public.consents k
                   where k.customer_id = c.id and k.purpose = 'marketing'
                   order by k.created_at desc, k.id desc limit 1), false)
  from public.customers c
  where c.auth_user_id = (select auth.uid()) and c.status in ('active', 'blocked')
$$;

-- ---------------------------------------------------------------- 3. set_marketing_consent
create or replace function public.set_marketing_consent(p_granted boolean, p_text_version text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_customer_id uuid := private.current_customer_id();
  v_version text;
  v_now boolean;
begin
  if v_customer_id is null then
    raise exception 'not_a_customer' using errcode = 'insufficient_privilege';
  end if;
  if p_granted is null or length(btrim(coalesce(p_text_version, ''))) = 0 then
    raise exception 'invalid_input';
  end if;
  v_version := private.require_consent_version('marketing', btrim(p_text_version));

  -- Status is checked again under the lock: the owner may have blocked the customer while this call waited.
  perform 1 from public.customers c where c.id = v_customer_id and c.status = 'active' for update;
  if not found then
    raise exception 'not_a_customer' using errcode = 'insufficient_privilege';
  end if;
  select k.status = 'granted' into v_now from public.consents k
  where k.customer_id = v_customer_id and k.purpose = 'marketing'
  order by k.created_at desc, k.id desc limit 1;

  if p_granted is distinct from coalesce(v_now, false) then
    insert into public.consents (customer_id, purpose, text_version, status, collection_method, created_at)
    values (v_customer_id, 'marketing', v_version, case when p_granted then 'granted' else 'revoked' end,
            'customer_profile', clock_timestamp());
    insert into public.audit_logs (actor_auth_user_id, action, target_table, target_id, metadata)
    values (auth.uid(), 'consent.marketing', 'customers', v_customer_id, jsonb_build_object('granted', p_granted));
  end if;

  return jsonb_build_object('marketing', p_granted);
end $$;

-- ---------------------------------------------------------------- 4. register_customer
create or replace function public.register_customer(
  p_full_name text,
  p_email text,
  p_accept_terms boolean,
  p_terms_version text,
  p_privacy_version text,
  p_marketing boolean,
  p_marketing_version text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_customer public.customers;
  v_card_id uuid;
  v_created boolean := false;
  v_email text;
  v_marketing_now boolean;
  v_terms text;
  v_privacy text;
  v_marketing_version text;
  v_at timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authorized' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.employees e where e.auth_user_id = v_uid) then
    raise exception 'not_allowed';
  end if;

  select '+' || u.phone into v_phone from auth.users u
  where u.id = v_uid and u.phone is not null and u.phone <> '' and u.phone_confirmed_at is not null;
  if v_phone is null then
    raise exception 'phone_not_verified';
  end if;

  if coalesce(p_accept_terms, false) is false then
    raise exception 'terms_required';
  end if;
  v_terms := private.require_consent_version('program_terms', btrim(p_terms_version));
  v_privacy := private.require_consent_version('privacy_notice', btrim(p_privacy_version));
  v_marketing_version := private.require_consent_version('marketing', btrim(p_marketing_version));

  -- Serialize concurrent registrations for the same phone.
  perform pg_advisory_xact_lock(hashtextextended('register_customer:' || v_phone, 0));

  -- Every path below holds the customer row: locked here, locked when linked, or created by this call.
  select * into v_customer from public.customers c where c.auth_user_id = v_uid for update;
  if not found then
    select * into v_customer from public.customers c where c.phone_e164 = v_phone for update;
    if found then
      if v_customer.auth_user_id is not null then
        raise exception 'phone_conflict';
      end if;
      update public.customers set auth_user_id = v_uid where id = v_customer.id returning * into v_customer;
    else
      v_email := nullif(lower(btrim(p_email)), '');
      if v_email is not null and exists (select 1 from public.customers c where lower(c.email) = v_email) then
        v_email := null;  -- taken: register without it rather than confirm the address to the caller
      end if;
      insert into public.customers (full_name, phone_e164, email, auth_user_id)
      values (btrim(p_full_name), v_phone, v_email, v_uid)
      returning * into v_customer;
      v_created := true;
    end if;
  end if;

  if v_customer.status <> 'active' then
    raise exception 'customer_not_active';
  end if;

  select c.id into v_card_id from public.loyalty_cards c where c.customer_id = v_customer.id and c.status = 'active';
  if v_card_id is null then
    if exists (select 1 from public.loyalty_cards c where c.customer_id = v_customer.id and c.status = 'blocked') then
      raise exception 'card_not_active';
    end if;
    insert into public.loyalty_cards (customer_id) values (v_customer.id) returning id into v_card_id;
  end if;

  v_at := clock_timestamp();

  -- Terms and privacy notice: record each version once.
  insert into public.consents (customer_id, purpose, text_version, status, collection_method, created_at)
  select v_customer.id, x.purpose, x.version, 'granted', 'web_form', v_at
  from (values ('program_terms', v_terms), ('privacy_notice', v_privacy)) as x (purpose, version)
  where not exists (
    select 1 from public.consents k
    where k.customer_id = v_customer.id and k.purpose = x.purpose and k.text_version = x.version and k.status = 'granted'
  );

  -- Marketing: a row only when the choice changes (no row = never consented).
  select k.status = 'granted' into v_marketing_now from public.consents k
  where k.customer_id = v_customer.id and k.purpose = 'marketing'
  order by k.created_at desc, k.id desc limit 1;
  if coalesce(p_marketing, false) is distinct from coalesce(v_marketing_now, false) then
    insert into public.consents (customer_id, purpose, text_version, status, collection_method, created_at)
    values (v_customer.id, 'marketing', v_marketing_version,
            case when p_marketing then 'granted' else 'revoked' end, 'web_form', v_at);
  end if;

  insert into public.audit_logs (actor_auth_user_id, action, target_table, target_id, metadata)
  values (v_uid, 'customer.register', 'customers', v_customer.id, jsonb_build_object('created', v_created));

  return jsonb_build_object('customer_id', v_customer.id, 'card_id', v_card_id, 'created', v_created,
                            'email_saved', v_email is not null);
end $$;

-- ---------------------------------------------------------------- privileges
-- Schema default privileges cannot remove the built-in EXECUTE for PUBLIC, so revoke explicitly.
-- set_marketing_consent and register_customer keep their grants (create or replace).
revoke execute on function public.withdraw_my_marketing_consent(), public.my_marketing_consent() from public, anon;
grant execute on function public.withdraw_my_marketing_consent(), public.my_marketing_consent() to authenticated;
