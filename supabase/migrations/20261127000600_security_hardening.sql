-- Phase 4.1: security hardening after the Phase 4 review (see docs/CUSTOMER.md, "Security review").
-- Phase 2/3 migrations are not changed; this only narrows what Phase 4 opened.
--
-- 1. Customers read their card, balance and history through get_my_card(), which returns
--    only what the card page shows. The direct customer read policies on cards, ledger and
--    redemptions are dropped: those rows carry employee ids, receipt amounts and idempotency keys.
-- 2. No API role can read loyalty_cards.qr_token (column privilege). Staff look a card up by
--    scanning it; the ledger functions (SECURITY DEFINER) still match tokens.
-- 3. rotate_card_qr_token(): the customer or the owner replaces a card's token. Same card,
--    same ledger, so the balance is kept; the old QR stops working at once.
-- 4. Consent text versions live in the database. register_customer and set_marketing_consent
--    accept only the current version, so a caller cannot record a version it chose.
-- 5. register_customer no longer tells a caller that an email belongs to another customer:
--    it registers without that email and reports email_saved = false.
-- 6. The sign-up hook allows phone sign-ups only. Staff accounts are created with the Admin API
--    (Dashboard "Add user"), which does not call the hook, so the email allowlist only opened
--    public self-sign-up for those addresses. It is removed.

-- ---------------------------------------------------------------- 1. card data for customers
drop policy loyalty_cards_read_own on public.loyalty_cards;
drop policy stamp_transactions_read_own on public.stamp_transactions;
drop policy reward_redemptions_read_own on public.reward_redemptions;

-- ---------------------------------------------------------------- 2. QR tokens are not listable
revoke select on public.loyalty_cards from authenticated;
grant select (id, customer_id, status, created_at) on public.loyalty_cards to authenticated;

-- The signed-in customer's active card, balance and last 10 ledger entries (type, delta, date only).
create function public.get_my_card() returns jsonb
language sql stable security definer set search_path = '' as $$
  with card as (
    select c.id, c.qr_token, c.created_at from public.loyalty_cards c
    where c.customer_id = private.current_customer_id() and c.status = 'active'
  ),
  recent as (
    select t.id, t.type, t.delta, t.created_at from public.stamp_transactions t
    where t.card_id = (select id from card)
    order by t.created_at desc, t.id desc limit 10
  )
  select jsonb_build_object(
    'card', (select jsonb_build_object('id', id, 'qr_token', qr_token, 'created_at', created_at) from card),
    'balance', coalesce((select public.calculate_stamp_balance(id) from card), 0),
    'transactions', coalesce(
      (select jsonb_agg(jsonb_build_object('id', id, 'type', type, 'delta', delta, 'created_at', created_at)
                        order by created_at desc, id desc) from recent),
      '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------- 3. token rotation
create function public.rotate_card_qr_token(p_card_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_card public.loyalty_cards;
begin
  select * into v_card from public.loyalty_cards c where c.id = p_card_id for update;
  -- Same answer for "no such card" and "not yours": ids reveal nothing.
  -- coalesce: for a non-customer current_customer_id() is NULL, and NOT (false OR NULL) would let them through.
  if not found or not (private.is_admin() or coalesce(v_card.customer_id = private.current_customer_id(), false)) then
    raise exception 'not_authorized' using errcode = 'insufficient_privilege';
  end if;
  if v_card.status <> 'active' then
    raise exception 'card_not_active';
  end if;

  update public.loyalty_cards
     set qr_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
   where id = p_card_id;

  insert into public.audit_logs (actor_auth_user_id, actor_employee_id, action, target_table, target_id, metadata)
  values (auth.uid(),
          (select e.id from public.employees e where e.auth_user_id = auth.uid() and e.status = 'active'),
          'card.qr_rotated', 'loyalty_cards', p_card_id, '{}'::jsonb);
  return jsonb_build_object('card_id', p_card_id);
end $$;

-- ---------------------------------------------------------------- 4. consent text versions
-- Change a version here (and in src/lib/registration.ts, which shows it) whenever a text changes.
create table private.consent_text_versions (
  purpose     text primary key check (purpose in ('program_terms', 'privacy_notice', 'marketing')),
  version     text not null check (length(btrim(version)) between 1 and 50),
  updated_at  timestamptz not null default now()
);
comment on table private.consent_text_versions is
  'Current version of each consent text. DRAFT values until the owner / legal advisor approves the texts.';
insert into private.consent_text_versions (purpose, version) values
  ('program_terms', 'draft-2026-11'),
  ('privacy_notice', 'draft-2026-11'),
  ('marketing', 'draft-2026-11');
revoke all on private.consent_text_versions from public, anon, authenticated;

create function private.require_consent_version(p_purpose text, p_version text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.consent_text_versions v where v.purpose = p_purpose and v.version = p_version) then
    raise exception 'consent_version_mismatch';
  end if;
  return p_version;
end $$;
-- Schema default privileges cannot remove the built-in EXECUTE for PUBLIC, so revoke explicitly.
revoke execute on function private.require_consent_version(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 4 + 5. register_customer
-- Same signature and behavior as migration 400, plus: versions must be current, and an email
-- already used by another customer is not saved instead of being reported.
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

  select * into v_customer from public.customers c where c.auth_user_id = v_uid;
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

  -- Terms and privacy notice: record each version once.
  insert into public.consents (customer_id, purpose, text_version, status, collection_method)
  select v_customer.id, x.purpose, x.version, 'granted', 'web_form'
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
    insert into public.consents (customer_id, purpose, text_version, status, collection_method)
    values (v_customer.id, 'marketing', v_marketing_version,
            case when p_marketing then 'granted' else 'revoked' end, 'web_form');
  end if;

  insert into public.audit_logs (actor_auth_user_id, action, target_table, target_id, metadata)
  values (v_uid, 'customer.register', 'customers', v_customer.id, jsonb_build_object('created', v_created));

  return jsonb_build_object('customer_id', v_customer.id, 'card_id', v_card_id, 'created', v_created,
                            'email_saved', v_email is not null);
end $$;

-- ---------------------------------------------------------------- 4. set_marketing_consent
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

  perform 1 from public.customers c where c.id = v_customer_id for update;
  select k.status = 'granted' into v_now from public.consents k
  where k.customer_id = v_customer_id and k.purpose = 'marketing'
  order by k.created_at desc, k.id desc limit 1;

  if p_granted is distinct from coalesce(v_now, false) then
    insert into public.consents (customer_id, purpose, text_version, status, collection_method)
    values (v_customer_id, 'marketing', v_version, case when p_granted then 'granted' else 'revoked' end, 'customer_profile');
    insert into public.audit_logs (actor_auth_user_id, action, target_table, target_id, metadata)
    values (auth.uid(), 'consent.marketing', 'customers', v_customer_id, jsonb_build_object('granted', p_granted));
  end if;

  return jsonb_build_object('marketing', p_granted);
end $$;

-- ---------------------------------------------------------------- 6. sign-up hook: phone only
create or replace function private.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_user jsonb := event -> 'user';
begin
  if v_user -> 'app_metadata' ->> 'provider' = 'phone'
     and nullif(v_user ->> 'phone', '') is not null
     and nullif(v_user ->> 'email', '') is null
     and coalesce((v_user ->> 'is_anonymous')::boolean, false) is false then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Sign-ups are restricted.'));
end $$;

drop table private.staff_signup_allowlist;

-- ---------------------------------------------------------------- privileges
revoke execute on function public.get_my_card(), public.rotate_card_qr_token(uuid) from public, anon;
grant execute on function public.get_my_card(), public.rotate_card_qr_token(uuid) to authenticated, service_role;
