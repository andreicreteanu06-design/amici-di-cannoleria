-- Restricts who can create a Supabase Auth account.
--
-- Phone OTP needs "Allow new users to sign up" ON (signInWithOtp creates the user),
-- which would also let anyone create email/password accounts. This hook, attached in
-- Supabase as the "Before User Created" Auth hook, allows only:
--   * phone sign-ups (provider 'phone', no email): customers, who still must pass the OTP;
--   * email accounts the owner has put on private.staff_signup_allowlist: employees.
-- Everything else (other emails, OAuth, anonymous) is rejected with 403.
-- Being an Auth user grants nothing by itself: data access needs a linked
-- customers row (phone verified) or an active employees row.
--
-- Enable in Supabase: Authentication > Hooks > Before User Created >
--   Postgres function private.hook_before_user_created (see docs/CUSTOMER.md).

create table private.staff_signup_allowlist (
  email       text primary key check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at  timestamptz not null default now()
);
comment on table private.staff_signup_allowlist is
  'Emails allowed to get an Auth account (employees). Add before creating the user in Supabase Auth.';

-- Not SECURITY DEFINER (Supabase recommendation): runs as supabase_auth_admin with explicit grants.
create function private.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_user jsonb := event -> 'user';
  v_email text := lower(btrim(nullif(v_user ->> 'email', '')));
  v_phone text := nullif(v_user ->> 'phone', '');
  v_provider text := v_user -> 'app_metadata' ->> 'provider';
begin
  if coalesce((v_user ->> 'is_anonymous')::boolean, false) is false then
    if v_provider = 'phone' and v_phone is not null and v_email is null then
      return '{}'::jsonb;
    end if;
    if v_provider = 'email' and v_phone is null and v_email is not null
       and exists (select 1 from private.staff_signup_allowlist a where a.email = v_email) then
      return '{}'::jsonb;
    end if;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Sign-ups are restricted.'));
end $$;

revoke all on private.staff_signup_allowlist from public, anon, authenticated;
revoke execute on function private.hook_before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant select on private.staff_signup_allowlist to supabase_auth_admin;
grant execute on function private.hook_before_user_created(jsonb) to supabase_auth_admin;
