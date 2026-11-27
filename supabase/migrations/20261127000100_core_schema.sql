-- Amici di Cannoleria: core schema.
-- One location, one program active at a time. Commercial rules live in
-- loyalty_programs and rewards; nothing here assumes thresholds, prices or expiry.
-- Stamp balances are never stored: they are the sum of stamp_transactions.

create schema if not exists private;  -- helpers not exposed through the Supabase API

-- ---------------------------------------------------------------- employees
create table public.employees (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid not null unique references auth.users (id) on delete restrict,
  display_name  text not null check (length(btrim(display_name)) between 1 and 100),
  role          text not null check (role in ('admin', 'staff')),
  status        text not null default 'active' check (status in ('active', 'disabled')),
  created_at    timestamptz not null default now()
);
comment on table public.employees is 'Staff accounts. role admin = owner. Linked 1:1 to a Supabase Auth user.';

-- ---------------------------------------------------------------- customers
create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  full_name   text not null check (length(btrim(full_name)) between 1 and 100),
  phone_e164  text not null unique check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email       text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  status      text not null default 'active' check (status in ('active', 'blocked', 'anonymized')),
  created_at  timestamptz not null default now()
);
create unique index customers_email_key on public.customers (lower(email)) where email is not null;
comment on column public.customers.phone_e164 is 'Normalized by the app before insert, e.g. +40722123456.';

-- ---------------------------------------------------------------- loyalty programs
-- Validates [{ "dow": 0-6 (0 = Sunday), "start": "HH:MM", "end": "HH:MM" | "24:00" }, ...]
create function private.is_valid_double_stamp_schedule(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'array' and not exists (
    select 1 from jsonb_array_elements(s) e
    where case
      when jsonb_typeof(e) <> 'object' then true
      when coalesce(e ->> 'dow', '') !~ '^[0-6]$' then true
      when coalesce(e ->> 'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then true
      when coalesce(e ->> 'end', '') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$' then true
      else (e ->> 'start')::time >= (e ->> 'end')::time
    end
  )
$$;

create table public.loyalty_programs (
  id                            uuid primary key default gen_random_uuid(),
  name                          text not null check (length(btrim(name)) between 1 and 100),
  status                        text not null default 'draft' check (status in ('draft', 'active', 'paused')),
  stamp_threshold               integer check (stamp_threshold > 0),
  signup_bonus_enabled          boolean not null default false,
  signup_bonus_stamps           integer not null default 0 check (signup_bonus_stamps >= 0),
  min_receipt_amount            numeric(10, 2) check (min_receipt_amount >= 0),
  stamp_inactivity_expiry_days  integer check (stamp_inactivity_expiry_days > 0),
  min_minutes_between_stamps    integer check (min_minutes_between_stamps > 0),
  double_stamp_schedule         jsonb not null default '[]'
                                check (private.is_valid_double_stamp_schedule(double_stamp_schedule)),
  approved_by                   uuid references public.employees (id) on delete restrict,
  approved_at                   timestamptz,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now(),
  constraint signup_bonus_needs_stamps check (not signup_bonus_enabled or signup_bonus_stamps > 0),
  constraint live_program_is_configured_and_approved check (
    status = 'draft' or (stamp_threshold is not null and approved_by is not null and approved_at is not null)
  )
);
create unique index loyalty_programs_one_active on public.loyalty_programs ((true)) where status = 'active';
create index loyalty_programs_approved_by_idx on public.loyalty_programs (approved_by);
comment on table public.loyalty_programs is
  'Commercial rules. Stays draft until the owner configures and approves them. NULL = rule not used.';
comment on column public.loyalty_programs.stamp_threshold is 'Stamps for a full card, shown to the customer as progress.';
comment on column public.loyalty_programs.stamp_inactivity_expiry_days is
  'If set, the whole balance expires after this many days without a visit. NULL = never.';
comment on column public.loyalty_programs.double_stamp_schedule is
  'Local Europe/Bucharest windows that give 2 stamps per visit.';

-- ---------------------------------------------------------------- rewards
create table public.rewards (
  id               uuid primary key default gen_random_uuid(),
  program_id       uuid not null references public.loyalty_programs (id) on delete restrict,
  name             text not null check (length(btrim(name)) between 1 and 100),
  description      text,
  required_stamps  integer not null check (required_stamps > 0),
  is_active        boolean not null default true,
  valid_from       timestamptz,
  valid_until      timestamptz,
  created_at       timestamptz not null default now(),
  constraint reward_validity_window check (valid_from is null or valid_until is null or valid_until > valid_from)
);
create index rewards_program_id_idx on public.rewards (program_id);

-- A program can only go live with at least one active reward.
create function private.check_program_has_reward() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'active' and not exists (
    select 1 from public.rewards r where r.program_id = new.id and r.is_active
  ) then
    raise exception 'program needs at least one active reward before activation' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger loyalty_programs_check_reward before insert or update on public.loyalty_programs
  for each row execute function private.check_program_has_reward();

-- ---------------------------------------------------------------- loyalty cards
create table public.loyalty_cards (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.customers (id) on delete restrict,
  -- 2 x 122 random bits from the CSPRNG behind gen_random_uuid(), hex encoded.
  qr_token     text not null unique default (
                 replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
               ) check (qr_token ~ '^[0-9a-f]{64}$'),
  status       text not null default 'active' check (status in ('active', 'blocked', 'replaced')),
  created_at   timestamptz not null default now()
);
create unique index loyalty_cards_one_active_per_customer on public.loyalty_cards (customer_id) where status = 'active';
create index loyalty_cards_customer_id_idx on public.loyalty_cards (customer_id);

-- ---------------------------------------------------------------- stamp ledger
create table public.stamp_transactions (
  id                       uuid primary key default gen_random_uuid(),
  card_id                  uuid not null references public.loyalty_cards (id) on delete restrict,
  program_id               uuid not null references public.loyalty_programs (id) on delete restrict,
  type                     text not null check (type in ('earn', 'signup_bonus', 'redemption', 'reversal', 'expiry')),
  delta                    integer not null check (delta <> 0),
  employee_id              uuid references public.employees (id) on delete restrict,
  visit_reference          text check (visit_reference is null or length(btrim(visit_reference)) between 1 and 100),
  receipt_amount           numeric(10, 2) check (receipt_amount >= 0),
  idempotency_key          uuid not null unique default gen_random_uuid(),
  reason                   text,
  reverses_transaction_id  uuid unique references public.stamp_transactions (id) on delete restrict,
  created_at               timestamptz not null default now(),
  constraint delta_sign_matches_type check (
    (type in ('earn', 'signup_bonus') and delta > 0)
    or (type in ('redemption', 'expiry') and delta < 0)
    or type = 'reversal'
  ),
  constraint reversal_links_original check ((type = 'reversal') = (reverses_transaction_id is not null)),
  constraint reversal_has_reason check (type <> 'reversal' or length(btrim(coalesce(reason, ''))) > 0)
);
create index stamp_transactions_card_created_idx on public.stamp_transactions (card_id, created_at);
create index stamp_transactions_program_id_idx on public.stamp_transactions (program_id);
create index stamp_transactions_employee_id_idx on public.stamp_transactions (employee_id);
create unique index stamp_transactions_one_per_visit on public.stamp_transactions (card_id, visit_reference)
  where visit_reference is not null and type = 'earn';
create unique index stamp_transactions_one_signup_bonus on public.stamp_transactions (card_id)
  where type = 'signup_bonus';
comment on table public.stamp_transactions is
  'Append-only ledger. Balance = sum(delta). Mistakes are fixed with a reversal row, never by editing.';

-- ---------------------------------------------------------------- redemptions
create table public.reward_redemptions (
  id                    uuid primary key default gen_random_uuid(),
  card_id               uuid not null references public.loyalty_cards (id) on delete restrict,
  reward_id             uuid not null references public.rewards (id) on delete restrict,
  employee_id           uuid not null references public.employees (id) on delete restrict,
  stamp_transaction_id  uuid not null unique references public.stamp_transactions (id) on delete restrict,
  redemption_reference  text not null unique default (
                          'R-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
                        ),
  idempotency_key       uuid not null unique,
  redeemed_at           timestamptz not null default now()
);
create index reward_redemptions_card_id_idx on public.reward_redemptions (card_id);
create index reward_redemptions_reward_id_idx on public.reward_redemptions (reward_id);
create index reward_redemptions_employee_id_idx on public.reward_redemptions (employee_id);

-- ---------------------------------------------------------------- offers
create table public.offers (
  id           uuid primary key default gen_random_uuid(),
  program_id   uuid not null references public.loyalty_programs (id) on delete restrict,
  title        text not null check (length(btrim(title)) between 1 and 120),
  description  text,
  status       text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  starts_at    timestamptz,
  ends_at      timestamptz,
  created_at   timestamptz not null default now(),
  constraint offer_window check (starts_at is null or ends_at is null or ends_at > starts_at)
);
create index offers_program_id_idx on public.offers (program_id);

-- ---------------------------------------------------------------- consents
-- Append-only history: the current state of a purpose is its latest row.
create table public.consents (
  id                 uuid primary key default gen_random_uuid(),
  customer_id        uuid not null references public.customers (id) on delete restrict,
  purpose            text not null check (purpose ~ '^[a-z][a-z0-9_]{1,49}$'),
  text_version       text not null check (length(btrim(text_version)) between 1 and 50),
  status             text not null check (status in ('granted', 'revoked')),
  collection_method  text not null check (collection_method ~ '^[a-z][a-z0-9_]{1,49}$'),
  created_at         timestamptz not null default now()
);
create index consents_customer_purpose_idx on public.consents (customer_id, purpose, created_at desc);

-- ---------------------------------------------------------------- referrals
create table public.referrals (
  id                    uuid primary key default gen_random_uuid(),
  referrer_customer_id  uuid not null references public.customers (id) on delete restrict,
  referred_customer_id  uuid not null unique references public.customers (id) on delete restrict,
  status                text not null default 'pending' check (status in ('pending', 'completed', 'cancelled')),
  created_at            timestamptz not null default now(),
  completed_at          timestamptz,
  constraint no_self_referral check (referrer_customer_id <> referred_customer_id)
);
create index referrals_referrer_idx on public.referrals (referrer_customer_id);

-- ---------------------------------------------------------------- audit log
create table public.audit_logs (
  id                  uuid primary key default gen_random_uuid(),
  actor_auth_user_id  uuid,
  actor_employee_id   uuid references public.employees (id) on delete restrict,
  action              text not null,
  target_table        text not null,
  target_id           uuid,
  metadata            jsonb not null default '{}',
  created_at          timestamptz not null default now()
);
create index audit_logs_target_idx on public.audit_logs (target_table, target_id);
create index audit_logs_created_at_idx on public.audit_logs (created_at);
create index audit_logs_actor_employee_idx on public.audit_logs (actor_employee_id);

-- ---------------------------------------------------------------- append-only guard
create function private.forbid_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only: % is not allowed', tg_table_name, lower(tg_op)
    using errcode = 'insufficient_privilege';
end $$;

create trigger stamp_transactions_append_only before update or delete on public.stamp_transactions
  for each row execute function private.forbid_change();
create trigger reward_redemptions_append_only before update or delete on public.reward_redemptions
  for each row execute function private.forbid_change();
create trigger consents_append_only before update or delete on public.consents
  for each row execute function private.forbid_change();
create trigger audit_logs_append_only before update or delete on public.audit_logs
  for each row execute function private.forbid_change();

-- ---------------------------------------------------------------- config change audit
create function private.audit_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_logs (actor_auth_user_id, actor_employee_id, action, target_table, target_id, metadata)
  values (
    auth.uid(),
    (select e.id from public.employees e where e.auth_user_id = auth.uid()),
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    (v_row ->> 'id')::uuid,
    case when tg_op = 'UPDATE' then jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new))
         else jsonb_build_object('row', v_row) end
  );
  return coalesce(new, old);
end $$;

create trigger loyalty_programs_audit after insert or update or delete on public.loyalty_programs
  for each row execute function private.audit_row_change();
create trigger rewards_audit after insert or update or delete on public.rewards
  for each row execute function private.audit_row_change();
create trigger employees_audit after insert or update or delete on public.employees
  for each row execute function private.audit_row_change();
