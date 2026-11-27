-- Phase 4: customer accounts (Supabase phone OTP), read access to their own data,
-- registration and marketing consent. Phase 2/3 objects are not changed; the new
-- RLS policies are additional (permissive policies are OR-ed with the employee ones).
--
-- A customer is a Supabase Auth user whose phone is verified (phone_confirmed_at,
-- set by Supabase only after a correct OTP) and who is linked to a customers row
-- through customers.auth_user_id. Customers get read access to their own rows only
-- and two write functions. They never get employee rights: is_employee()/is_admin()
-- look only at public.employees.

-- ---------------------------------------------------------------- link to Supabase Auth
alter table public.customers
  add column auth_user_id uuid unique references auth.users (id) on delete set null;
comment on column public.customers.auth_user_id is
  'Supabase Auth user who proved ownership of phone_e164 by OTP. NULL if the account was deleted (ledger kept).';

-- ---------------------------------------------------------------- RLS helper
create function private.current_customer_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select c.id from public.customers c where c.auth_user_id = auth.uid() and c.status = 'active'
$$;
revoke execute on function private.current_customer_id() from public;
grant execute on function private.current_customer_id() to authenticated;

-- ---------------------------------------------------------------- customer read policies
-- `(select ...)` evaluates the helper once per query.
create policy customers_read_own on public.customers for select to authenticated
  using (id = (select private.current_customer_id()));

create policy loyalty_cards_read_own on public.loyalty_cards for select to authenticated
  using (customer_id = (select private.current_customer_id()));

create policy stamp_transactions_read_own on public.stamp_transactions for select to authenticated
  using (card_id in (select c.id from public.loyalty_cards c where c.customer_id = (select private.current_customer_id())));

create policy reward_redemptions_read_own on public.reward_redemptions for select to authenticated
  using (card_id in (select c.id from public.loyalty_cards c where c.customer_id = (select private.current_customer_id())));

create policy consents_read_own on public.consents for select to authenticated
  using (customer_id = (select private.current_customer_id()));

-- Customers see a program only once it is live (active or paused), never a draft.
create policy loyalty_programs_read_live on public.loyalty_programs for select to authenticated
  using (status <> 'draft' and (select private.current_customer_id()) is not null);

create policy rewards_read_live on public.rewards for select to authenticated
  using (
    is_active
    and (select private.current_customer_id()) is not null
    and exists (select 1 from public.loyalty_programs p where p.id = program_id and p.status <> 'draft')
  );

-- ---------------------------------------------------------------- register_customer
-- Creates (or returns) the caller's customer profile and active card.
-- The phone comes from auth.users, never from the caller. Idempotent: calling it
-- again returns the same customer and card and only records changed consents.
create function public.register_customer(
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
  v_marketing_now boolean;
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
  if length(btrim(coalesce(p_terms_version, ''))) = 0 or length(btrim(coalesce(p_privacy_version, ''))) = 0
     or length(btrim(coalesce(p_marketing_version, ''))) = 0 then
    raise exception 'consent_version_required';
  end if;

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
      if p_email is not null and btrim(p_email) <> '' and exists (
        select 1 from public.customers c where lower(c.email) = lower(btrim(p_email))
      ) then
        raise exception 'email_in_use';
      end if;
      insert into public.customers (full_name, phone_e164, email, auth_user_id)
      values (btrim(p_full_name), v_phone, nullif(lower(btrim(p_email)), ''), v_uid)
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
  from (values ('program_terms', btrim(p_terms_version)), ('privacy_notice', btrim(p_privacy_version))) as x (purpose, version)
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
    values (v_customer.id, 'marketing', btrim(p_marketing_version),
            case when p_marketing then 'granted' else 'revoked' end, 'web_form');
  end if;

  insert into public.audit_logs (actor_auth_user_id, action, target_table, target_id, metadata)
  values (v_uid, 'customer.register', 'customers', v_customer.id, jsonb_build_object('created', v_created));

  return jsonb_build_object('customer_id', v_customer.id, 'card_id', v_card_id, 'created', v_created);
end $$;

-- ---------------------------------------------------------------- set_marketing_consent
create function public.set_marketing_consent(p_granted boolean, p_text_version text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_customer_id uuid := private.current_customer_id();
  v_now boolean;
begin
  if v_customer_id is null then
    raise exception 'not_a_customer' using errcode = 'insufficient_privilege';
  end if;
  if p_granted is null or length(btrim(coalesce(p_text_version, ''))) = 0 then
    raise exception 'invalid_input';
  end if;

  perform 1 from public.customers c where c.id = v_customer_id for update;
  select k.status = 'granted' into v_now from public.consents k
  where k.customer_id = v_customer_id and k.purpose = 'marketing'
  order by k.created_at desc, k.id desc limit 1;

  if p_granted is distinct from coalesce(v_now, false) then
    insert into public.consents (customer_id, purpose, text_version, status, collection_method)
    values (v_customer_id, 'marketing', btrim(p_text_version), case when p_granted then 'granted' else 'revoked' end, 'customer_profile');
    insert into public.audit_logs (actor_auth_user_id, action, target_table, target_id, metadata)
    values (auth.uid(), 'consent.marketing', 'customers', v_customer_id, jsonb_build_object('granted', p_granted));
  end if;

  return jsonb_build_object('marketing', p_granted);
end $$;

revoke execute on function public.register_customer(text, text, boolean, text, text, boolean, text) from public, anon;
revoke execute on function public.set_marketing_consent(boolean, text) from public, anon;
grant execute on function
  public.register_customer(text, text, boolean, text, text, boolean, text),
  public.set_marketing_consent(boolean, text)
to authenticated, service_role;
